FROM node:14-bullseye-slim@sha256:0f5b374fae506741ff14db84daff2937ae788e88fb48a6c66d15de5ee808ccd3 AS toolchain
# Pin Debian Bullseye repositories to a historical snapshot
# for reproducible builds of this legacy Raccoon environment.
RUN sed -i 's|deb http://deb.debian.org/debian bullseye main|deb http://snapshot.debian.org/archive/debian/20230411T000000Z bullseye main|' /etc/apt/sources.list && \
    sed -i 's|deb http://deb.debian.org/debian-security bullseye-security main|deb http://snapshot.debian.org/archive/debian-security/20230411T000000Z bullseye-security main|' /etc/apt/sources.list && \
    sed -i 's|deb http://deb.debian.org/debian bullseye-updates main|deb http://snapshot.debian.org/archive/debian/20230411T000000Z bullseye-updates main|' /etc/apt/sources.list
# install gcc
RUN apt-get -o Acquire::Check-Valid-Until=false update -y && \
    apt-get install -qq -y --no-install-recommends \
    gcc \
    g++ \
    libc6-dev \
    python \
    python3-pip \
    ffmpeg \
    libsm6 \
    libxext6 \
    dcmtk \
    cmake \
    make \
    swig \
    netcat \
    imagemagick \
    wget

FROM toolchain AS deps
WORKDIR /
RUN wget -q --tries=3 --timeout=40 -O libiconv.tar.gz https://distfiles.macports.org/libiconv/libiconv-1.16.tar.gz && \
    echo "e6a1b1b589654277ee790cce3734f07876ac4ccfaecbee8afa0b649cf529cc04  libiconv.tar.gz" | sha256sum -c - && \
    tar xzf libiconv.tar.gz && cd libiconv-1.16 && ./configure --prefix=/usr/local/apps && make -j2 && make install
WORKDIR /nodejs/raccoon
RUN npm install -g npm@8.19.4 --no-audit --no-fund
COPY app/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund
COPY pm2/ /opt/pm2/
RUN --mount=type=cache,target=/root/.npm npm ci --prefix /opt/pm2 --omit=dev --no-audit --no-fund
# Exclude development fixtures and bundled native build trees from the final COPY.
RUN cd node_modules/dicom-to-json && mv build/Release/dcmtk.node /tmp/dcmtk.node && \
    rm -rf build out Release.rar && mkdir -p build/Release && mv /tmp/dcmtk.node build/Release/
RUN find node_modules /opt/pm2/node_modules -type d \( -name tests -o -name test -o -name __tests__ -o -name fixtures -o -name .git \) -prune -exec rm -rf '{}' + && \
    find node_modules /opt/pm2/node_modules -type f \( -iname '*.dcm' -o -iname '*.dicom' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.log' -o -iname '*.bak' -o -iname '*.key' -o -iname '*.pfx' -o -name '.env*' \) -delete && \
    node -e "for (const m of ['bcrypt','sharp','dicom-to-json']) require(m)"

RUN rm -rf /usr/local/lib/node_modules/npm/node_modules/node-gyp/test && \
    find /usr/local/lib/node_modules/npm node_modules /opt/pm2 -name http_signing.md -delete && \
    cp /libiconv-1.16/COPYING.LIB /usr/local/apps/share/COPYING.LIB

FROM toolchain AS python-deps
COPY app/requirements.txt /tmp/requirements.txt
COPY python-constraints.txt /tmp/python-constraints.txt
RUN python3 -m pip install --no-cache-dir --target=/opt/python -r /tmp/requirements.txt -c /tmp/python-constraints.txt numpy Werkzeug && \
    find /opt/python -type d \( -name tests -o -name test -o -name __pycache__ \) -prune -exec rm -rf '{}' +

# Third-party wheels include sample images outside their test directories.
RUN rm -rf /opt/python/pydicom/data/test_files /opt/python/pydicom/data/charset_files \
           /opt/python/matplotlib/mpl-data/sample_data && \
    find /opt/python -type f \( -iname '*.dcm' -o -iname '*.dicom' -o -iname '*.jpg' -o -iname '*.jpeg' \) -delete

FROM toolchain AS system-files
COPY runtime_root.py /tmp/runtime_root.py
RUN python3 /tmp/runtime_root.py

FROM scratch AS runtime
COPY --from=system-files /runtime/ /
ENV PATH=/usr/local/bin:/usr/bin:/bin HOME=/home/node

WORKDIR /nodejs/raccoon
COPY --from=deps /usr/local/apps /usr/local/apps
COPY --from=deps /opt/pm2 /opt/pm2
COPY --from=deps /usr/local/lib/node_modules/npm /opt/npm
COPY --from=deps /nodejs/raccoon/node_modules ./node_modules
COPY --from=python-deps /opt/python /opt/python
COPY app/ ./
COPY render-viewer.cjs entrypoint.sh ./
RUN ln -sfn /opt/npm/bin/npm-cli.js /usr/local/bin/npm && ln -sfn /opt/npm/bin/npx-cli.js /usr/local/bin/npx && \
    mkdir -p /home/node temp pm2log /dicomFiles && \
    chown node:node /home/node temp pm2log /dicomFiles public/html/BL/bluelight/data && chmod 755 entrypoint.sh
ENV NODE_ENV=production PYTHONPATH=/opt/python DCMDICTPATH=/nodejs/raccoon/models/dcmtk/dicom.dic DICOM_STORE_ROOTPATH=/dicomFiles SERVER_HOST=0.0.0.0 SERVER_PORT=8081
USER node
EXPOSE 8081
ENTRYPOINT ["/nodejs/raccoon/entrypoint.sh"]
CMD ["/opt/pm2/node_modules/.bin/pm2-runtime","start","server.js"]
