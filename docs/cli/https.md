# HTTPS

`secure` promotes a parked site to a linked entry and serves it over HTTPS using the local certificate authority; `unsecure` stops serving it over HTTPS. See [HTTPS & Certificates](../guide/https.md).

| Command | Description | Example |
| --- | --- | --- |
| `cipi-local secure <NAME>` | Serve a site over HTTPS (promotes a parked site to a linked entry). | `cipi-local secure blog` |
| `cipi-local unsecure <NAME>` | Stop serving a site over HTTPS. | `cipi-local unsecure blog` |

```sh
cipi-local secure blog      # https://blog.test is now served with a trusted cert
cipi-local unsecure blog    # back to http only
```

> [!TIP]
> For the browser to trust the certificate, the local CA must be installed in your OS trust store. Run `sudo cipi-local elevate trust` once (see [Elevation](elevation.md)).
