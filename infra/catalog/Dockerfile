ARG WEBSITE_BASE
FROM ${WEBSITE_BASE}
# Unpack once, preserving the exporter's hard links across historical URLs.
ADD catalog.tar /opt/modelsphere/catalog/current/
ARG CATALOG_REVISION
LABEL io.modelsphere.catalog.revision=$CATALOG_REVISION
