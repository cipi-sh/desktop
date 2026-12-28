# Providers

**Servers** → **Providers** connects the services around your servers: DNS, virtual machines, storage, mail, monitoring. You see and change what is there without opening another dashboard.

There are 33, among them Cloudflare, Hetzner, DigitalOcean and AWS, and four apps of the Cipi suite: Mario, Hub, IndieStats and Newsletter. They are the connectors of [cipi/gui](https://github.com/cipi-sh/gui), and run on your computer.

## Before you start

The connectors are written in PHP and need **PHP 8.3 or newer** in your local environment. If it is not there, the page offers to install it.

## Add an account

1. **Add provider**, and pick it.
2. The form says what the provider needs and where to find it. Give a token only the permissions listed.
3. **Connect** checks it with the provider before saving.

You can add several accounts of the same provider, say one per client.

What you enter is kept in the macOS Keychain, or in the keyring of your Linux desktop. It is never shown again. To change it, **Edit** the account; a field you leave empty stays as it was.

## Use it

An account has a page for each thing the provider offers, such as zones, servers or buckets. Rows open to their details and to what is inside them: a zone opens to its DNS records.

A field that takes an address, such as a DNS record, can also take the name of one of your servers.

Deleting something that holds data, like a machine or a bucket, asks you to type its name.

## If it does not work

- **Check** on an account asks the provider again and shows its own words.
- **This build has no connectors**: you run a copy built without them. The [released packages](https://github.com/cipi-sh/desktop/releases/latest) have them.
