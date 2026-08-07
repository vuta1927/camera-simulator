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
          docker.image('node:24-slim').inside('-u root') {
            sh '''
              set -e
              apt-get update
              apt-get install -y --no-install-recommends python3 make g++ ca-certificates
              npm ci
              npm run lint
              npm test
            '''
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
