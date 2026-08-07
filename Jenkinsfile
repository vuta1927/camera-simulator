pipeline {
  agent any

  options {
    disableConcurrentBuilds()
  }

  stages {
    stage('Checkout') {
      steps {
        checkout scm
      }
    }

    stage('Install & Test') {
      steps {
        script {
          // '-u root': .inside() otherwise runs as the Jenkins agent's host
          // UID (to match workspace file ownership), which can't apt-get.
          // Named volumes for npm's cache + ffmpeg-static's download cache
          // (~/.cache) persist across builds on this host -- ffmpeg-static's
          // postinstall fetches a ~28MB binary from GitHub with a hardcoded
          // 30s timeout and no retry; measured throughput here is only
          // ~1.5MB/s (~19s for the file alone, no headroom once it's
          // competing with the rest of npm ci's traffic), so without a
          // cache this occasionally times out. Caching means it's only
          // ever fetched once.
          docker.image('node:24-slim').inside(
            '-u root -v camera-simulator-ci-npm-cache:/root/.npm -v camera-simulator-ci-download-cache:/root/.cache'
          ) {
            sh 'apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates'
            // Backstop for a cold cache / first run.
            retry(2) {
              sh 'npm ci'
            }
            sh 'npm run lint'
            sh 'npm test'
          }
        }
      }
    }

    stage('Deploy') {
      when {
        branch 'main'
      }
      steps {
        // No registry push, no SSH: the Jenkins host IS the deploy target.
        // Never add -v here — it would delete the camera-simulator-data volume.
        sh 'docker compose up -d --build'
      }
    }
  }

  // No post/cleanWs(): docker-compose.yml bind-mounts ./docker/mediamtx.yml
  // into the mediamtx container. That bind source must keep existing in this
  // workspace for as long as the container might restart (host reboot,
  // dockerd restart, `restart: unless-stopped`) -- wiping the workspace
  // between builds would break mediamtx on the next such restart.
}
