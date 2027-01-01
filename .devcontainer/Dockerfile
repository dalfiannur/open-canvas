# syntax=docker/dockerfile:1
# The Dev Container: Bun 1.4.4, the packageManager version CI installs, with Git, Git LFS, and SSH.
# Each developer builds it from this file, so its apt packages are pinned too.
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d

ARG CA_CERTIFICATES_VERSION=20250419
ARG GIT_VERSION=1:2.47.3-0+deb13u1
ARG GIT_LFS_VERSION=3.6.1-1+deb13u1
ARG OPENSSH_CLIENT_VERSION=1:10.0p1-7+deb13u4

USER root

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        ca-certificates=${CA_CERTIFICATES_VERSION} \
        git=${GIT_VERSION} \
        git-lfs=${GIT_LFS_VERSION} \
        openssh-client=${OPENSSH_CLIENT_VERSION} \
    && rm -rf /var/lib/apt/lists/* \
    && git lfs install --system \
    && install -d -o bun -g bun \
        /workspace/opencanvas/node_modules \
        /workspace/opencanvas/packages/scene-graph/node_modules \
        /workspace/opencanvas/packages/std/node_modules \
        /workspace/opencanvas/packages/theme/node_modules \
        /workspace/opencanvas/packages/pen/node_modules \
        /workspace/opencanvas/packages/collab/node_modules \
        /workspace/opencanvas/packages/embed/node_modules \
        /workspace/opencanvas/packages/kiwi/node_modules \
        /workspace/opencanvas/packages/fig/node_modules \
        /workspace/opencanvas/packages/core/node_modules \
        /workspace/opencanvas/packages/dom-css/node_modules \
        /workspace/opencanvas/packages/design-jsx/node_modules \
        /workspace/opencanvas/packages/emit/node_modules \
        /workspace/opencanvas/packages/vue/node_modules \
        /workspace/opencanvas/packages/cli/node_modules \
        /workspace/opencanvas/packages/mcp/node_modules \
        /workspace/opencanvas/packages/docs/node_modules \
        /workspace/opencanvas/tools/docs/node_modules

USER bun
