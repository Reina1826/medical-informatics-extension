#!/bin/bash
set -euo pipefail

for value in "$MONGO_APP_USERNAME" "$MONGO_APP_PASSWORD" "$MONGO_INITDB_DATABASE"; do
  case "$value" in
    ""|*[!A-Za-z0-9_-]*)
      echo "Mongo application account values must use ASCII letters, digits, underscore, or hyphen" >&2
      exit 1
      ;;
  esac
done

mongo --quiet --host 127.0.0.1 "$MONGO_INITDB_DATABASE" --eval \
  "db.getSiblingDB('admin').createUser({user:'$MONGO_APP_USERNAME',pwd:'$MONGO_APP_PASSWORD',roles:[{role:'readWrite',db:'$MONGO_INITDB_DATABASE'}]})"
