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

    stage('Deploy') {
      // No `when { branch 'main' }` guard: this is a plain Pipeline job
      // (not Multibranch), permanently pointed at `main` via its own SCM
      // config -- env.BRANCH_NAME is never set outside Multibranch/GitHub
      // Organization jobs, so that guard always evaluated false here and
      // silently skipped every deploy. Every build through this job already
      // is `main` by construction; if this job's SCM config ever changes to
      // build other branches too, reintroduce a guard using env.GIT_BRANCH
      // (set by the core Git plugin, e.g. 'origin/main') instead.
      steps {
        // No registry push, no SSH: the Jenkins host IS the deploy target.
        // Never add -v here — it would delete the camera-simulator-data volume.
        // docker-compose.yml's ${VAR} placeholders (ports, limits, etc. —
        // see .env.example) are resolved from a Jenkins "Secret file"
        // credential rather than a plaintext .env sitting in the workspace.
        // --env-file points compose straight at Jenkins' own temp copy of
        // it (auto-deleted when this block exits); nothing is written to
        // disk here beyond what Jenkins itself manages.
        withCredentials([file(credentialsId: 'camera-simulator-env', variable: 'ENV_FILE')]) {
          sh 'docker compose --env-file "$ENV_FILE" up -d --build'
        }
      }
    }
  }

  // No post/cleanWs(): docker-compose.yml bind-mounts ./docker/mediamtx.yml
  // into the mediamtx container. That bind source must keep existing in this
  // workspace for as long as the container might restart (host reboot,
  // dockerd restart, `restart: unless-stopped`) -- wiping the workspace
  // between builds would break mediamtx on the next such restart.
}
