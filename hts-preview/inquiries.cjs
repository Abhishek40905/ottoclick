const https = require('node:https');

const ORIGIN = '103.160.129.7';
const SITE_HOST = 'ottoclick.in';
const MAX_BODY_BYTES = 16384;
const responseHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function respond(res, status, message, headers = {}) {
  res.writeHead(status, { ...responseHeaders, ...headers });
  res.end(JSON.stringify({ success: false, message }));
}

function forwardInquiry(body) {
  return new Promise((resolve, reject) => {
    // Connect to HTS directly while retaining the original TLS name and Apache virtual host.
    const upstream = https.request({
      hostname: ORIGIN,
      servername: SITE_HOST,
      path: '/api/inquiries',
      method: 'POST',
      headers: {
        Host: SITE_HOST,
        'Content-Type': 'application/json',
        'Content-Length': body.length,
        Accept: 'application/json',
      },
      timeout: 8000,
    }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) upstream.destroy(new Error('Oversized enquiry response'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({ response, body: Buffer.concat(chunks) }));
    });
    upstream.on('timeout', () => upstream.destroy(new Error('Enquiry origin timed out')));
    upstream.on('error', reject);
    upstream.end(body);
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return respond(res, 405, 'Submit enquiries using the contact form.', { Allow: 'POST' });
  }
  if (req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return respond(res, 415, 'The enquiry must be sent as JSON.');
  }
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
    return respond(res, 413, 'The enquiry is too large.');
  }
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return respond(res, 413, 'The enquiry is too large.');
      chunks.push(chunk);
    }
    const { response, body } = await forwardInquiry(Buffer.concat(chunks));
    if (!response.headers['content-type']?.startsWith('application/json') ||
        ![201, 400, 413, 415, 422, 429, 503].includes(response.statusCode)) {
      throw new Error('Unexpected response from enquiry origin');
    }
    const retry = response.headers['retry-after'];
    res.writeHead(response.statusCode, { ...responseHeaders, ...(retry && { 'Retry-After': retry }) });
    res.end(body);
  } catch {
    respond(res, 503, 'The enquiry could not be saved. Please retry or contact us by phone.');
  }
};
