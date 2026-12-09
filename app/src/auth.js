import { timingSafeEqual } from 'node:crypto';

function safeEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function basicAuth(req, res, next) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return next(); // ingen spärr lokalt om inget lösenord är satt

  const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
  if (scheme === 'Basic' && encoded) {
    const [user, pass] = Buffer.from(encoded, 'base64').toString().split(':');
    if (user === 'admin' && safeEqual(pass ?? '', password)) return next();
  }

  res.set('WWW-Authenticate', 'Basic realm="Posters Batch Manager"');
  res.status(401).send('Inloggning krävs');
}
