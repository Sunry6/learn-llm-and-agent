# Jenkins Agent 可观测性设计

构建可观测的 Jenkins Agent 需覆盖**调度状态、底层资源、Remoting 通信稳定性**与**构建执行链路**四个层面。

## 一、核心观测维度与采集选型

| 观测维度 | 核心信号与指标 | 推荐采集方案 |
| :--- | :--- | :--- |
| **调度与容量** | 在线/离线节点数、空闲/繁忙 Executor 数、各 Label 队列等待时长 | Jenkins `Prometheus Metrics` 插件或 `OpenTelemetry` 插件 |
| **底层资源与构建归因** | CPU/内存、CPU 限流、磁盘 I/O、Workspace 空间与 inode、单次构建资源消耗 | `opentelemetry-agent-metrics`、`node_exporter`、`cAdvisor` / `kube-state-metrics` |
| **Remoting 进程健康** | `agent.jar` 的 JVM 堆内存与 GC、WebSocket/TCP 断连、OOM 强杀 | JMX Exporter + `remoting.log` / `jnlp` 容器日志采集 |
| **构建链路与日志** | Pipeline/Stage/Step 耗时、Agent 步骤执行耗时、构建工具内部耗时、结构化日志 | Jenkins `OpenTelemetry` 插件 + `otel-cli` / 构建工具 OTel 扩展 |

## 二、基于 OpenTelemetry 的全链路观测

1. **开启 Agent 与 Remoting 探针**：在 Jenkins `OpenTelemetry` 插件的 Advanced / Configuration Properties 中配置：
   ```properties
   otel.instrumentation.jenkins.agent.enabled=true
   otel.instrumentation.jenkins.remoting.enabled=true
   otel.exporter.otlp.protocol=http/protobuf
   ```
2. **透传环境变量至构建工具**：勾选 `Export OpenTelemetry configuration as environment variables`，将构建脚本内部耗时接入同一条 Trace。
3. **单次构建资源归因**：使用 `opentelemetry-agent-metrics`（`onMonit`）将宿主机/Pod 指标打上 `jobName`、`jobId`、`workerId` 标签并挂载精确时间窗口的 Grafana 链接。

## 三、按部署形态补齐监控

- **K8s 动态 Agent**：重点监控 CPU Throttling（编译变慢但无报错）、OOMKilled（Agent 突然失联）、Pod 调度与拉镜耗时，以及 `jnlp` 容器 stderr 日志。
- **静态 VM / 物理机 Agent**：部署 `node_exporter`（盯死 Workspace 磁盘空间与 inode）、对 `agent.jar` 挂载 JMX Exporter 监控 GC 停顿，集中采集 `remoting.log` 与宿主机 `dmesg`。

## 四、优先落地的 4 条核心告警

1. **调度阻塞**：某 Label 队列等待持续 > 5 分钟，或 Executor 利用率持续 > 90%。
2. **节点失稳**：静态 Agent 10 分钟内重连 > 2 次，或 K8s Agent Pod 出现 `OOMKilled` / `Evicted`。
3. **资源红线**：Workspace 磁盘或 inode 使用率 > 85%；K8s 容器 CPU Throttling > 30%。
4. **耗时劣化**：核心流水线 P95 总耗时环比上涨 > 30%。
