// SPDX-License-Identifier: MIT
// Run only on a trusted server. The URL must come from the deployment operator.
import { pathToFileURL } from 'node:url';
import { createKerfineClient } from '../sdk/index.mjs';

const id = /^[A-Za-z0-9_-]{1,128}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function configuration(env) {
  function read(name, pattern) {
    const value = env[name];
    if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Check ' + name + '.');
    return value;
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('Enable TLS certificate verification.');
  const raw = read('KERFINE_BASE_URL', /^https:\/\/[^\s/@?#\\]+\/?$/);
  let url;
  try { url = new URL(raw); } catch { throw new Error('Check KERFINE_BASE_URL.'); }
  if (raw !== url.origin && raw !== url.origin + '/') throw new Error('Use a canonical HTTPS origin.');
  return {
    baseUrl: url.origin, apiKey: read('KERFINE_API_KEY', /^ki_[a-zA-Z0-9_-]{40,100}$/),
    binding: {
      environment: 'live',
      organizationId: read('KERFINE_ORGANIZATION_ID', uuid),
      applicationId: read('KERFINE_APPLICATION_ID', id),
      connectionId: read('KERFINE_CONNECTION_ID', uuid),
      branchId: read('KERFINE_BRANCH_ID', id),
    },
  };
}

function requireJson(response) {
  if (response.status !== 200 || response.redirected ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Error('Unexpected response.');
  }
}

// Only these two GETs are allowed. Never accept a destination from the OpenAPI body.
export async function checkConnection(env, send = fetch) {
  const { baseUrl, apiKey, binding } = configuration(env);
  const api = baseUrl + '/api/v1';
  try {
    const response = await send(api + '/openapi', {
      method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
      signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json' },
    });
    requireJson(response);
    const spec = await response.json();
    if (spec.openapi !== '3.1.0' || spec.info?.version !== '1.3.0' ||
        spec['x-kerfine-billing'] !== 'live' || !spec.paths?.['/billing/context']?.get) {
      throw new Error('Unexpected API.');
    }
  } catch {
    throw new Error('Cannot verify live billing API 1.3.0. No API key was sent.');
  }

  let status;
  try {
    const client = createKerfineClient({ baseUrl, apiKey, binding,
      fetchImpl: async (url, init) => {
        if (url !== api + '/billing/context' || init.method !== 'GET' ||
            init.body !== undefined || init.redirect !== 'error') throw new Error('Unexpected request.');
        const response = await send(url, init);
        if (Number.isInteger(response.status)) status = response.status;
        requireJson(response);
        return response;
      },
    });
    const context = await client.getBillingContext();
    if (!context.currencies.includes('CZK')) throw new Error('Unexpected currency.');
    return { connected: true, environment: 'live', currency: 'CZK', maxLines: context.maxLines,
      canPrepare: context.grants.includes('billing:prepare') };
  } catch {
    // No upstream responses, identifiers or credentials in logs.
    const code = status && status !== 200 ? ' (HTTP ' + status + ')' : '';
    throw new Error('Cannot confirm the billing context' + code + '. Check access and the expected binding.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await checkConnection(process.env), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
