# API

The **API** area writes requests, keeps them in collections, and checks what comes back. It starts from your own sites: it finds their APIs by itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/api-dark.png">
  <img src="../screenshots/api-light.png" alt="A request of a collection, with its answer and the checks that passed">
</picture>

## Start from what you have

**Found in your sites** lists the APIs Cipi recognised:

- an **OpenAPI or Swagger** file, in the project or served by it: Scramble, L5-Swagger, Scribe and the like;
- the API of **WordPress**;
- the routes of `routes/api.php` in **Laravel**, when there is no file.

**Make a collection** turns one into requests that are ready to send, with the sign-in, the parameters and an example of each body.

Or paste something in the box at the top: the address of an API or of its documentation, a `curl` command, an OpenAPI file, a Postman collection or environment.

## Send a request

Write the address, or paste a `curl` command there and the whole request fills in. Then **Send**, or <kbd>⌘</kbd> <kbd>↵</kbd> (`Ctrl+Enter`).

Parameters, sign-in (Bearer, Basic, API key), headers and body (JSON, form, files, GraphQL) each have their place. Your `.test` sites answer over HTTPS with nothing to set.

The answer has its status, its time and its size, the body you can fold and search, the headers and the cookies. With a click on a value of the body you copy it, check it, or keep it.

**Code** gives the request as cURL, Laravel, PHP, JavaScript or Python.

## Variables and environments

`{{base_url}}` in an address, a header or a body is a variable. A collection has its own values, and an **environment** has others for the same names: this computer, staging, live. Choose it at the top right.

Under **After**, an answer can be *kept for the next requests*: the token of the sign-in, or the id of what was just made.

Secret values are in the keychain of this computer, or in the keyring of your Linux desktop. They are never exported.

## Checks

Under **After**, say what an answer has to be: its status, a header, a value, how long it took. They are looked at each time.

**Run all of it** sends a whole collection in order and says what passed. At first only the requests that read are ticked. When a collection comes from OpenAPI, every answer is also compared with what the file says it should be.

## When the API changes

A collection made from a file remembers where it was. **Read the file again** shows what is new, changed and gone, and leaves alone what you wrote: values, notes, checks.

## Take it elsewhere

**Export** writes a collection as **OpenAPI 3.1**, in YAML or JSON, or as a **Postman** collection. Passwords, tokens and secret variables are left out.

A collection of requests written by hand becomes a description of your API this way: it is a good start for the documentation you never had time to write.
