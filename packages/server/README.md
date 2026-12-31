# Company server

This version was never run on Linux. The commands and engine flags below were not tried.

Create a system user named `peruere` with no login shell. Make `/var/lib/peruere-server` owned by that user with mode `0700`. Put `server.json` there with mode `0600`. Put the checkout under `/opt/peruere` and give the service user read access. Use Node 24. The checkout needs both the server and core source files. This server needs no npm install.

```json
{
  "listen": { "host": "0.0.0.0", "port": 8443 },
  "names": ["10.0.0.5", "think.company.example"],
  "engine": { "address": "http://127.0.0.1:8080", "kind": "llama.cpp" },
  "perPerson": { "atOnce": 2, "waiting": 10 },
  "longest": { "minutes": 30, "tokens": 16384 }
}
```

The first name goes into invitations. List every name and IP address people will use. TLS is on by default and the server saves its own certificate and key. The app trusts the key it saw when somebody joined. So when you renew a certificate of your own, keep its key (certbot has `--reuse-key` for that), or everybody has to join again. To use company files, set `certificate` to an object with `cert` and `key` paths. Relative paths start in the data folder. Protect the private key with mode `0600`. If a company gate handles TLS, set `tls` to `false`, set the listen host to `127.0.0.1`, and set `certificate.cert` to the gate's public certificate for the invitation fingerprint. The gate's public port must match the configured port. Keep gate request and response logging off. Use `--data PATH` on the service and owner commands if you choose a different folder.

An engine address can use loopback, a private IPv4 address or a unique local IPv6 address. Use HTTPS for an engine on another machine so prompts and the optional `engine.key` are protected on the network. Bind engines to loopback when they run beside the service. Give each engine a stable public model name. Set `engine.atOnce` to match the engine's capacity when needed.

Save this as `/etc/systemd/system/peruere-server.service` and start it with `systemctl enable --now peruere-server.service` after the engine is ready.

```ini
[Unit]
Description=Company model server
After=network.target

[Service]
User=peruere
Group=peruere
WorkingDirectory=/opt/peruere
ExecStart=/usr/bin/node /opt/peruere/packages/server/src/main.ts start
StateDirectory=peruere-server
StateDirectoryMode=0700
UMask=0077
ProtectSystem=strict
ProtectHome=true
NoNewPrivileges=true
PrivateTmp=true
LimitCORE=0
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Start llama.cpp with a model already on disk. Leave disk prompt caching, slot saves and local media access disabled. The flags below also turn off the RAM prompt cache and request logging. So the engine reads every chat from the beginning each time, and nobody can find out from the speed of an answer what somebody else wrote. If you trust everybody on this server and want faster answers in long chats, leave out `--no-cache-prompt`: the last chat then stays in the memory of the graphics card until the next one takes its place. Not tried. [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)

```sh
llama-server --host 127.0.0.1 --port 8080 --model /srv/models/model.gguf --alias company-model --log-disable --no-cache-prompt --cache-ram 0 --no-cache-idle-slots --no-slots --no-ui
```

For vLLM, change the engine kind to `vllm`. The command below disables request and output logs, access logs and stats. Prefix caching stays on, so long chats go on quickly: the server gives each person a secret salt of their own, so nobody meets what somebody else wrote. It is only in memory. To keep nothing between two requests, add `--no-enable-prefix-caching`. Leave cache offloading and external connectors off. Not tried. [vLLM serve documentation](https://docs.vllm.ai/en/latest/cli/serve/) [vLLM prefix caching documentation](https://docs.vllm.ai/en/latest/design/prefix_caching/)

```sh
vllm serve /srv/models/model --host 127.0.0.1 --port 8080 --served-model-name company-model --disable-log-requests --disable-log-outputs --disable-uvicorn-access-log --disable-log-stats
```

Keep engine diagnostics and crash dumps out of persistent storage. Both engines process prompts in memory. Run these commands from the checkout as the service user. Hand the invitation line to Ben privately. Issue another invitation with the same name for a second device. Use `people` to get device IDs, `remove-device` to revoke one device, or `remove` to revoke all devices for a person.

```sh
sudo -u peruere node packages/server/src/main.ts invite "Ben"
sudo -u peruere node packages/server/src/main.ts people
sudo -u peruere node packages/server/src/main.ts remove-device DEVICE_ID
sudo -u peruere node packages/server/src/main.ts remove "Ben"
sudo -u peruere node packages/server/src/main.ts state
sudo -u peruere node packages/server/src/main.ts usage 7
```

Usage keeps daily totals for 90 days. The server asks for token counts on streamed requests by default. A client can turn that off with `stream_options.include_usage`. Counts depend on what the engine returns. `longest.tokens` limits every answer of llama.cpp. For other engines it limits the answers whose request names a limit, as the app always does; `longest.minutes` holds for all. Once a waiting comment has gone out, an ensuing failure is sent as a stream event because the HTTP status has already been sent.
