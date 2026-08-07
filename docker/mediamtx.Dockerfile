# Bakes the compose-mode MediaMTX config into the image instead of
# bind-mounting ./docker/mediamtx.yml from the checkout. Required because
# the Jenkins deploy runs `docker compose` from INSIDE a Jenkins container
# against the HOST's Docker daemon (mounted docker.sock): a bind-mount
# source path is resolved on the host's filesystem, where the Jenkins
# workspace path doesn't exist -- dockerd then auto-creates it as an empty
# directory and the mount fails with "not a directory". Baking the file in
# removes the host-path dependence entirely; config changes take effect on
# the next `docker compose up -d --build` (which rebuilds this image).
FROM bluenviron/mediamtx:1.20.0
COPY mediamtx.yml /mediamtx.yml
