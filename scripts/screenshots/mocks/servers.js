/* Fixtures for the Servers area: see ../mock.js. Three fictional servers, and
 * the answers of their API by "METHOD /path". */
(() => {
  const NOW = Math.floor(new Date(2026, 10, 27, 11, 3).getTime() / 1000);
  const server = (id, name, extra = {}) => ({
    id, name, url: `https://${name}.example.com`, production: false, paused: false, from_cli: false, ip: null, hostname: name,
    cipi: "6.1.0", access_client_id: null, last_seen: NOW - 40, last_error: null, ...extra,
  });
  let servers = [
    server("a1b2c3d4e5", "web-01", { production: true, ip: "203.0.113.10", from_cli: true }),
    server("b2c3d4e5f6", "web-02", { production: true, ip: "203.0.113.24" }),
    server("c3d4e5f6a7", "staging", { ip: "198.51.100.7", cipi: "5.42.1", last_seen: NOW - 7200, last_error: "staging.example.com does not answer. Check that the server is on and that its API is reachable from here." }),
  ];
  globalThis.__MOCK_AREAS = {
    ...globalThis.__MOCK_AREAS,
    servers_list: () => servers,
    servers_importable: () => [
      { name: "client-a", url: "https://panel.client-a.example", problem: null },
      { name: "old.box", url: "https://old.example.com", problem: "Its name has characters the app cannot use. Rename it in cipi-cli." },
    ],
  };
})();
