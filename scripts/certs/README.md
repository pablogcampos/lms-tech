# Supabase database CA

Public trust anchor downloaded over HTTPS from:
https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

Subject: Supabase Root 2021 CA. Expires 2031-04-26.
SHA-256 certificate fingerprint:
80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA

The migration client retains certificate-chain and hostname verification. URL SSL
parameters are removed because node-postgres would otherwise replace the explicit
CA configuration. This file contains no private key or application credential.
