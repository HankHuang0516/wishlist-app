/**
 * Test servers listen on 127.0.0.1 only.
 *
 * supertest starts a server with `listen(0)`, on every interface, and then connects to 127.0.0.1. macOS lets that
 * server take a port on which another program already listens on 127.0.0.1, and the request then reaches the other
 * program: a random 404 or a timeout (publicListingReport failed 4 of 21 runs on the Mac, 2026-12-24).
 * Bound to 127.0.0.1, the system picks a port nobody else uses there.
 *
 * `listen(0, '127.0.0.1')` is no substitute inside supertest: it reads the port at once, and a listen with a host
 * is asynchronous. `_listen2` is where Node binds; without it, tests run as before.
 */
const net = require('node:net');
const MARK = Symbol.for('wishlist.test.loopback');
const bind = net.Server.prototype._listen2;

if (typeof bind === 'function' && !bind[MARK]) {
    const loopback = function (address, port, type, backlog, fd, ...rest) {
        const everyInterface = address === null && typeof port === 'number' && port >= 0 && !(typeof fd === 'number' && fd >= 0);
        return everyInterface ? bind.call(this, '127.0.0.1', port, 4, backlog, fd, ...rest) : bind.call(this, address, port, type, backlog, fd, ...rest);
    };
    loopback[MARK] = true;
    net.Server.prototype._listen2 = loopback;
}
