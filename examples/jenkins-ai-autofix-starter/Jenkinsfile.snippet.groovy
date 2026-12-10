// 将以下片段合入你们 React 项目的 Jenkinsfile
// 作用：让下游抽取脚本直接读取结构化报告，准确率从日志正则的 60% 提升至 99%

pipeline {
  agent any

  stages {
    stage('Lint') {
      steps {
        // 同时保留终端报错退出码与 JSON 报告
        sh 'pnpm exec eslint src --format json --output-file eslint-report.json'
      }
    }

    stage('Unit Test') {
      steps {
        // Vitest 示例（Jest 可配合 jest-junit）
        sh 'pnpm test -- --run --reporter=default --reporter=junit --outputFile=junit.xml'
      }
    }

    stage('Snyk Scan') {
      steps {
        // 保留失败退出码的同时将结构化漏洞结果写入 snyk-report.json
        sh 'snyk test --json-file-output=snyk-report.json --severity-threshold=high'
      }
    }
  }

  post {
    always {
      // 即使构建失败也要归档，供上游轮询脚本调用 /testReport/api/json 和 /artifact/* 拉取
      junit allowEmptyResults: true, testResults: 'junit.xml'
      archiveArtifacts artifacts: 'snyk-report.json,eslint-report.json', allowEmptyArchive: true
    }
  }
}
