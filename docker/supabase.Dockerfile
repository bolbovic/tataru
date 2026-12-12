FROM node:24-alpine
ARG SUPABASE_CLI_VERSION=2.75.0
RUN apk add --no-cache bash curl docker-cli tar \
    && SUPABASE_INSTALL_DIR=/usr/local/bin curl -fsSL https://raw.githubusercontent.com/supabase/cli/main/install | bash -s -- --version ${SUPABASE_CLI_VERSION} --install-dir /usr/local/bin --no-modify-path \
    && supabase --version
WORKDIR /workspace
ENV SUPABASE_SERVICES_HOSTNAME=host.docker.internal
ENTRYPOINT ["supabase"]
