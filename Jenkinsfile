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
      //
      // IMPORTANT (Docker-outside-of-Docker): this Jenkins runs inside a
      // container against the HOST's Docker daemon, so compose services
      // must never bind-mount workspace paths -- the daemon resolves those
      // on the host's filesystem, where the workspace doesn't exist.
      // Everything is shipped via built images and named volumes instead
      // (see docker-compose.yml / docker/mediamtx.Dockerfile).
      steps {
        // No registry push, no SSH: the Jenkins host IS the deploy target.
        // Never add -v here — it would delete the camera-simulator-data volume.
        // docker-compose.yml's ${VAR} placeholders (ports, limits, etc. —
        // see .env.example) are resolved from a Jenkins "Secret file"
        // credential rather than a plaintext .env sitting in the workspace.
        // --env-file points compose straight at Jenkins' own temp copy of
        // it (auto-deleted when this block exits).
        // Explicit `down` before `up`: containers are always removed and
        // recreated fresh rather than relying on compose's config-hash
        // reuse decision, which once kept restarting a container whose
        // mount structure was corrupted by an earlier failed create.
        withCredentials([file(credentialsId: 'camera-simulator-env', variable: 'ENV_FILE')]) {
          sh 'docker compose --env-file "$ENV_FILE" down'
          sh 'docker compose --env-file "$ENV_FILE" up -d --build'
        }
      }
    }
  }
}
