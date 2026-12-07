# aiusagemcp in a container. It installs the published npm package, so the image and npm stay the same build.
# Build: docker buildx build --build-arg VERSION=0.1.0 -t rachitasthana/aiusagemcp:0.1.0 .
FROM node:22-bookworm-slim
ARG VERSION=latest
RUN npm install -g aiusagewebmcp@${VERSION} && npm cache clean --force
LABEL org.opencontainers.image.title="aiusagemcp" \
      org.opencontainers.image.description="MCP server and local dashboard of what your AI coding agents cost, from ccusage." \
      io.modelcontextprotocol.server.name="io.github.racstan/aiusagemcp" \
      org.opencontainers.image.source="https://github.com/racstan/aiusagemcp" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
USER node
WORKDIR /home/node
EXPOSE 4848
# Listen on every address inside the container; the page still only answers to localhost and 127.0.0.1,
# so publish the port on 127.0.0.1 (docker run -p 127.0.0.1:4848:4848 ...).
ENTRYPOINT ["aiusagemcp"]
# The dashboard by default; `docker run -i --rm ... aiusagemcp mcp` runs the MCP server on stdio instead
# (system notifications are not shown from inside a container).
CMD ["dashboard", "--host", "0.0.0.0", "--no-open"]
