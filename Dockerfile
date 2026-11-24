FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node work/ ./work/
ENV CYPRESS_PREVIEW_HOST=0.0.0.0
EXPOSE 43171
USER node
CMD ["node", "work/test-cypress-pilot.mjs", "--preview"]
