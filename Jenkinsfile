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
          // Named volumes persist npm's own package cache and our own
          // pre-seeded ffmpeg binary cache (see below) across builds.
          docker.image('node:24-slim').inside(
            '-u root -v camera-simulator-ci-npm-cache:/root/.npm -v camera-simulator-ci-download-cache:/root/.cache'
          ) {
            sh 'apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates curl gzip'
            // ffmpeg-static's own postinstall downloader has a hardcoded
            // 30s timeout with no retry, and consistently loses that race
            // under this host's real npm-ci-time load (confirmed across 3
            // separate CI runs -- an isolated `curl` with no competing
            // traffic succeeds in ~19s, but it never once completed inside
            // the actual npm ci, so ffmpeg-static's own internal cache was
            // never populated either). Fetch it ourselves with curl's own
            // generous retry/timeout into the persisted cache volume, then
            // point FFMPEG_BIN at it -- ffmpeg-static's installer skips its
            // download entirely once a file already exists at that path
            // (see node_modules/ffmpeg-static/install.js).
            // NB: release tag is pinned to match ffmpeg-static's pinned
            // version (5.3.0 -> b6.1.1) -- bump alongside any
            // ffmpeg-static upgrade in package.json.
            sh '''
              set -e
              FFMPEG_BIN_PATH=/root/.cache/ffmpeg-static-bin/ffmpeg
              mkdir -p "$(dirname "$FFMPEG_BIN_PATH")"
              if [ ! -x "$FFMPEG_BIN_PATH" ]; then
                echo "Seeding ffmpeg-static binary cache (one-time)..."
                curl -fL --retry 5 --retry-delay 5 --max-time 180 \
                  -o /tmp/ffmpeg.gz \
                  https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-linux-x64.gz
                gunzip -c /tmp/ffmpeg.gz > "$FFMPEG_BIN_PATH"
                rm -f /tmp/ffmpeg.gz
                chmod +x "$FFMPEG_BIN_PATH"
              fi
            '''
            withEnv(['FFMPEG_BIN=/root/.cache/ffmpeg-static-bin/ffmpeg']) {
              // Backstop for generic npm registry flakiness.
              retry(2) {
                sh 'npm ci'
              }
              sh 'npm run lint'
              sh 'npm test'
            }
          }
        }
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
