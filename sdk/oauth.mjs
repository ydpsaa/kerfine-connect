// SPDX-License-Identifier: MIT
// Confidential web clients. The pending record belongs to a private, single-use server session.
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const allowed = new Set(['billing:read','billing:prepare','billing:files']);
function ensure(ok) { if (!ok) throw new Error('Invalid KERFINE OAuth transaction.'); }
function target(baseUrl, callback) {
  ensure(typeof window==='undefined');
  const service = new URL(baseUrl), redirect = new URL(callback);
  ensure(service.origin+'/'===service.href && service.protocol==='https:' && redirect.href===callback &&
    redirect.protocol==='https:' && !redirect.username && !redirect.password && !redirect.port && !redirect.search &&
    !redirect.hash && /^\/[A-Za-z0-9_/-]+$/.test(redirect.pathname));
  return service.origin;
}
export async function beginBillingAuthorization({baseUrl,clientId,redirectUri,grants}) {
  const origin = target(baseUrl,redirectUri);
  ensure(typeof clientId==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(clientId) && Array.isArray(grants) &&
    grants.includes('billing:read') && grants.every(g=>allowed.has(g)) && grants.length===new Set(grants).size);
  const scope=grants.join(' '), verifier=random(), state=random();
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const params = new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:redirectUri,
    scope,state,code_challenge:challenge,code_challenge_method:'S256'});
  return {authorizationUrl:origin+'/billing/authorize?'+params,
    pending:{origin,clientId,redirectUri,scope,state,verifier,expiresAt:Date.now()+600000}};
}
export async function completeBillingAuthorization({pending,callbackUrl,clientSecret,fetchImpl=fetch}) {
  const {origin,clientId,redirectUri,scope,state,verifier,expiresAt} = pending;
  const callback=new URL(callbackUrl),params=callback.searchParams;
  ensure(target(origin,redirectUri)===origin && !callback.hash && !callback.password && !callback.username &&
    callback.origin+callback.pathname===redirectUri && Date.now()<expiresAt &&
    /^[a-zA-Z0-9_-]{43}$/.test(state) && params.getAll('state').length===1 && params.get('state')===state &&
    params.getAll('code').length===1 && [...params.keys()].length===2 &&
    /^[a-zA-Z0-9_-]{43}$/.test(params.get('code')) && typeof clientSecret==='string' &&
    /^[a-zA-Z0-9_-]{43,128}$/.test(clientSecret));
  const result=await fetchImpl(origin+'/api/v1/oauth/token',{
    method:'POST',redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Basic '+btoa(clientId+':'+clientSecret),'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({grant_type:'authorization_code',code:params.get('code'),redirect_uri:redirectUri,code_verifier:verifier}),
  });
  ensure(result.status===200 && !result.redirected && result.headers.get('content-type')?.split(';')[0]==='application/json');
  let grant;
  try {grant=await result.json();} catch {throw new Error('Invalid KERFINE token response.');}
  ensure(grant?.applicationId===clientId && grant.scope===scope && grant.token_type==='Bearer' &&
    grant.environment==='sandbox' && /^[a-f0-9-]{36}$/i.test(grant.organizationId) &&
    /^oauth_[a-f0-9]{64}$/.test(grant.connectionId) && typeof grant.branchId==='string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(grant.branchId) && /^ki_[a-zA-Z0-9_-]{43}$/.test(grant.access_token) &&
    Number.isInteger(grant.expires_in) && grant.expires_in>0 && grant.expires_in<=3600);
  return grant;
}
