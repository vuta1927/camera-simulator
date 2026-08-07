pipeline {
  agent any

  options {
    disableConcurrentBuilds()
  }

  stages {
    stage('Checkout') {
      steps {
        checkout scm
        // Self-heal a stale directory at this exact path: if
        // docker/mediamtx.yml (a bind-mount SOURCE for the mediamtx
        // service) was ever missing here during a prior `docker compose
        // up`, Docker auto-creates missing bind-mount sources as empty
        // directories (create_host_path) -- and since this workspace is
        // deliberately never wiped (see bottom comment), that directory
        // would otherwise persist forever, because a plain `checkout scm`
        // doesn't force-replace a conflicting directory with the tracked
        // file of the same name.
        sh '''
          set -e
          echo "--- whoami/id ---"
          whoami; id
          if [ -d docker/mediamtx.yml ]; then
            echo "docker/mediamtx.yml is a stale directory, not the tracked file -- repairing"
            rm -rf docker/mediamtx.yml
            git checkout -- docker/mediamtx.yml
          fi
          echo "--- post-checkout+self-heal state ---"
          ls -la docker/
          stat docker/mediamtx.yml
        '''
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
        // Explicit `down` before `up`: without it, `up` may reuse an
        // existing container object if compose sees no config change --
        // including one that never finished starting (e.g. this repo's
        // mediamtx.yml stale-directory failure), whose overlay2 mount
        // structure was already corrupted by that earlier failed attempt
        // and won't self-correct just because the host-side file got
        // fixed (confirmed: identical overlay2 hash in the error both
        // times). `down` has no `-v`, so camera-simulator-data is untouched.
        withCredentials([file(credentialsId: 'camera-simulator-env', variable: 'ENV_FILE')]) {
          sh 'echo "--- pre-down state ---"; ls -la docker/; stat docker/mediamtx.yml'
          sh 'docker compose --env-file "$ENV_FILE" down'
          sh 'echo "--- post-down/pre-up state ---"; ls -la docker/; stat docker/mediamtx.yml'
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
