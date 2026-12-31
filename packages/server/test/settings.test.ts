import assert from 'node:assert/strict'
import { test } from 'node:test'
import { settings } from '../src/settings.ts'

export const example = {
  listen: { host: '127.0.0.1', port: 8443 },
  names: ['company.test', '127.0.0.1', '::1'],
  engine: { kind: 'other', address: 'http://127.0.0.1:8080', atOnce: 1 },
  perPerson: { atOnce: 2, waiting: 10 },
  longest: { minutes: 30, tokens: 16_384 },
}

test('Settings errors use exact messages', () => {
  const cases: [unknown, string][] = [
    [null, 'Server settings must be an object.'],
    [{ ...example, listen: { host: 'localhost', port: 0 } }, 'Set listen.host to an IP address and listen.port to a port from 1 to 65535.'],
    [{ ...example, names: [] }, 'Set names to a list of certificate addresses.'],
    [{ ...example, tls: 1 }, 'Set tls to true or false.'],
    [{ ...example, tls: false, listen: { host: '0.0.0.0', port: 8443 } }, 'Without TLS the server must listen on 127.0.0.1.'],
    [{ ...example, certificate: {} }, 'Set certificate.cert and certificate.key to file paths.'],
    [{ ...example, tls: false }, 'Supply the gate certificate for invitations when TLS is off.'],
    [{ ...example, engine: { ...example.engine, address: 'bad' } }, 'Set engine.address to an HTTP or HTTPS origin.'],
    [{ ...example, engine: { ...example.engine, address: 'http://8.8.8.8' } }, 'The engine must be on this machine or at a private IP address.'],
    [{ ...example, engine: { ...example.engine, kind: 'bad' } }, 'Set engine.kind to llama.cpp, vllm or other.'],
    [{ ...example, engine: { ...example.engine, key: 'bad key' } }, 'Set engine.key to a valid Bearer key.'],
    [{ ...example, engine: { ...example.engine, atOnce: 0 } }, 'Set engine.atOnce to a positive integer.'],
    [{ ...example, perPerson: { atOnce: 0, waiting: 10 } }, 'Set perPerson.atOnce to a positive integer and perPerson.waiting to a nonnegative integer.'],
    [{ ...example, longest: { minutes: -1, tokens: 1 } }, 'Set longest.minutes from 1 to 35791 and longest.tokens to a positive integer.'],
  ]
  for (const [value, message] of cases) assert.throws(() => settings(value), { message })
  assert.equal(settings(example).engine.address, example.engine.address)
})
