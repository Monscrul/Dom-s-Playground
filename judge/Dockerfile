FROM node:22-bookworm-slim
ARG TARGETARCH
ARG WASI_VERSION=32
ARG WASMTIME_VERSION=48.0.11
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils && rm -rf /var/lib/apt/lists/*
RUN set -eux; \
    case "$TARGETARCH" in arm64) sdk_arch=arm64; wasm_arch=aarch64 ;; amd64) sdk_arch=x86_64; wasm_arch=x86_64 ;; *) exit 1 ;; esac; \
    mkdir -p /opt/wasi-sdk /opt/wasmtime; \
    curl -fsSL "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${WASI_VERSION}/wasi-sdk-${WASI_VERSION}.0-${sdk_arch}-linux.tar.gz" -o /tmp/sdk.tgz; \
    tar -xzf /tmp/sdk.tgz --strip-components=1 -C /opt/wasi-sdk; \
    curl -fsSL "https://github.com/bytecodealliance/wasmtime/releases/download/v${WASMTIME_VERSION}/wasmtime-v${WASMTIME_VERSION}-${wasm_arch}-linux.tar.xz" -o /tmp/wasm.txz; \
    tar -xJf /tmp/wasm.txz --strip-components=1 -C /opt/wasmtime; \
    rm /tmp/sdk.tgz /tmp/wasm.txz
WORKDIR /worker
COPY worker.mjs job.mjs ./
USER 65532:65532
ENTRYPOINT ["node", "job.mjs"]
