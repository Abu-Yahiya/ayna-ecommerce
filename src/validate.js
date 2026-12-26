// Server-side input validation. Each helper throws a 400 HttpError with a field map.
import { bad } from './http.js';

export class Validator {
  constructor(data) {
    this.data = data && typeof data === 'object' ? data : {};
    this.errors = {};
    this.out = {};
  }
  fail(field, msg) { if (!this.errors[field]) this.errors[field] = msg; }

  str(field, { label = field, required = false, min = 0, max = 500, pattern, patternMsg, trim = true, def = '' } = {}) {
    let v = this.data[field];
    if (v === undefined || v === null) v = '';
    if (typeof v !== 'string') v = String(v);
    if (trim) v = v.trim();
    if (!v) {
      if (required) this.fail(field, `${label} is required`);
      this.out[field] = def;
      return this;
    }
    if (v.length < min) this.fail(field, `${label} must be at least ${min} characters`);
    if (v.length > max) this.fail(field, `${label} must be at most ${max} characters`);
    if (pattern && !pattern.test(v)) this.fail(field, patternMsg || `${label} is not valid`);
    this.out[field] = v;
    return this;
  }

  int(field, { label = field, required = false, min = -Infinity, max = Infinity, def = null } = {}) {
    const raw = this.data[field];
    if (raw === undefined || raw === null || raw === '') {
      if (required) this.fail(field, `${label} is required`);
      this.out[field] = def;
      return this;
    }
    const n = Number(raw);
    if (!Number.isInteger(n)) { this.fail(field, `${label} must be a whole number`); return this; }
    if (n < min) this.fail(field, `${label} must be at least ${min}`);
    if (n > max) this.fail(field, `${label} must be at most ${max}`);
    this.out[field] = n;
    return this;
  }

  bool(field) {
    const v = this.data[field];
    this.out[field] = v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
    return this;
  }

  oneOf(field, values, { label = field, required = true, def } = {}) {
    const v = this.data[field];
    if (v === undefined || v === null || v === '') {
      if (required) this.fail(field, `${label} is required`);
      this.out[field] = def;
      return this;
    }
    if (!values.includes(v)) this.fail(field, `${label} is not valid`);
    this.out[field] = v;
    return this;
  }

  email(field, { required = false, label = 'Email' } = {}) {
    this.str(field, { label, required, max: 254, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, patternMsg: 'Enter a valid email address' });
    if (this.out[field]) this.out[field] = this.out[field].toLowerCase();
    return this;
  }

  phone(field, { required = true, label = 'Phone' } = {}) {
    const raw = String(this.data[field] ?? '').replace(/[\s-]/g, '');
    if (!raw) {
      if (required) this.fail(field, `${label} is required`);
      this.out[field] = '';
      return this;
    }
    const n = normalizePhone(raw);
    if (!n) this.fail(field, 'Enter a valid Bangladeshi mobile number, e.g. 01712345678');
    this.out[field] = n || raw;
    return this;
  }

  password(field, { label = 'Password' } = {}) {
    const v = typeof this.data[field] === 'string' ? this.data[field] : '';
    if (v.length < 8) this.fail(field, `${label} must be at least 8 characters`);
    else if (v.length > 200) this.fail(field, `${label} is too long`);
    this.out[field] = v;
    return this;
  }

  done() {
    if (Object.keys(this.errors).length) {
      const first = Object.values(this.errors)[0];
      throw bad(first, this.errors);
    }
    return this.out;
  }
}

export const v = (data) => new Validator(data);

/** Normalises Bangladeshi mobile numbers to 01XXXXXXXXX, or returns null. */
export function normalizePhone(raw) {
  const s = String(raw || '').replace(/[\s()-]/g, '');
  const m = s.match(/^(?:\+?88)?(01[3-9]\d{8})$/);
  return m ? m[1] : null;
}

export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ঀ-৿]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';
}
