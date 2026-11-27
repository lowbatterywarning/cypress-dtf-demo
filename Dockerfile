FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node work/ ./work/
ENV CYPRESS_PREVIEW_HOST=0.0.0.0
ENV CYPRESS_STUDIO_PUBLIC_ORIGIN=https://cypress-demo.zamfara.org
EXPOSE 43171
USER node
CMD ["node", "work/test-cypress-pilot.mjs", "--preview"]
