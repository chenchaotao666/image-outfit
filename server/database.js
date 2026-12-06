const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ApiError } = require('./contract');

const { shopDocument } = require('../miniprogram/shared/shop-document');

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const secret = () => crypto.randomBytes(32).toString('hex');

function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, identity TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
      expires INTEGER NOT NULL, age_requests INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS wardrobe_rewards (
      owner TEXT NOT NULL REFERENCES users(id), event TEXT NOT NULL, amount INTEGER NOT NULL,
      PRIMARY KEY(owner,event)
    );
    CREATE TABLE IF NOT EXISTS wardrobe_invites (
      owner TEXT PRIMARY KEY REFERENCES users(id), code TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS wardrobe_campaigns (
      owner TEXT PRIMARY KEY REFERENCES users(id), link TEXT NOT NULL, submitted INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      user_id TEXT NOT NULL REFERENCES users(id), id TEXT NOT NULL, created_at TEXT NOT NULL,
      content TEXT NOT NULL, PRIMARY KEY(user_id, id)
    );
    CREATE INDEX IF NOT EXISTS report_history ON reports(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS wardrobe_photos (
      owner TEXT NOT NULL REFERENCES users(id), hash TEXT NOT NULL, id TEXT NOT NULL UNIQUE,
      mime TEXT NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(owner,hash)
    );
    CREATE TABLE IF NOT EXISTS try_on_images (
      user_id TEXT NOT NULL REFERENCES users(id), id TEXT NOT NULL, jpeg BLOB NOT NULL,
      created_at INTEGER NOT NULL, PRIMARY KEY(user_id,id)
    );
    CREATE TABLE IF NOT EXISTS user_documents (
      user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK(kind IN ('wardrobe','bangda')),
      revision INTEGER NOT NULL, mutation TEXT NOT NULL, content TEXT NOT NULL,
      PRIMARY KEY(user_id, kind)
    );
  `);
  const query = sql => db.prepare(sql);
  const day = () => new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  function rewards(owner) {
    db.prepare('INSERT OR IGNORE INTO wardrobe_invites VALUES (?,?)').run(owner, digest(owner).slice(0,12));
    const rows = query('SELECT event,amount FROM wardrobe_rewards WHERE owner=?').all(owner);
    return {balance:rows.reduce((sum,row)=>sum+row.amount,0), checked:rows.some(r=>r.event==='check:'+day()),
      invited:rows.some(r=>r.event==='accepted'), code:query('SELECT code FROM wardrobe_invites WHERE owner=?').get(owner).code,
      campaignPending:!!query('SELECT 1 FROM wardrobe_campaigns WHERE owner=?').get(owner)};
  }
  function rewardAction(owner, input) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const add=(id,event,amount)=>query('INSERT OR IGNORE INTO wardrobe_rewards VALUES (?,?,?)').run(id,event,amount);
      if(input?.action==='check') add(owner,'check:'+day(),1);
      else if(input?.action==='invite') {
        const host=query('SELECT owner FROM wardrobe_invites WHERE code=?').get(String(input.code || '').trim().toLowerCase());
        if(!host || host.owner===owner) throw new ApiError('INVALID_CODE','请输入好友的邀请码');
        if(!add(owner,'accepted',1).changes)throw new ApiError('ALREADY_ACCEPTED','已领取过邀请奖励');
        add(host.owner,'invited:'+owner,1);
      } else if(input?.action==='campaign'){
        let url;try{url=new URL(input.link);}catch{}
        if(!url || url.protocol!=='https:' || url.href.length>1000)throw new ApiError('INVALID_LINK','请填写完整的 HTTPS 帖子链接');
        query('INSERT INTO wardrobe_campaigns VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET link=excluded.link,submitted=excluded.submitted').run(owner,url.href,Date.now());
      } else throw new ApiError('INVALID_ACTION','请选择任务');
      const result=rewards(owner);db.exec('COMMIT');return result;
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  return {
    products: require('./wardrobe/product-library').productLibrary(db),
    references: require('./wardrobe/reference-library').library(db),
    rewards,rewardAction,
    savePhoto(owner,mime,bytes) {
      const hash = digest(bytes);
      query('INSERT INTO wardrobe_photos VALUES (?,?,?,?,?) ON CONFLICT(owner,hash) DO NOTHING').run(owner,hash,secret(),mime,bytes);
      return query('SELECT id FROM wardrobe_photos WHERE owner=? AND hash=?').get(owner,hash);
    },
    photo(id) {
      return query('SELECT mime,bytes FROM wardrobe_photos WHERE id=?').get(id);
    },
    close: () => db.close(),
    tryOnImage(userId,id) {
      return query('SELECT jpeg FROM try_on_images WHERE user_id=? AND id=?').get(userId,id)?.jpeg;
    },
    saveTryOn(userId,id,jpeg) {
      query('INSERT OR IGNORE INTO try_on_images VALUES (?,?,?,?)').run(userId,id,jpeg,Date.now());
      query(`DELETE FROM try_on_images WHERE user_id=? AND created_at<? AND NOT EXISTS (
        SELECT 1 FROM user_documents d WHERE d.user_id=try_on_images.user_id AND instr(d.content,try_on_images.id)>0
      )`).run(userId,Date.now()-7*86400000);
    },
    login(identity) {
      const now = Date.now();
      query('DELETE FROM sessions WHERE expires <= ?').run(now);
      db.exec('BEGIN IMMEDIATE');
      try {
        if (query('SELECT count(*) AS count FROM sessions').get().count >= 100) {
          throw new ApiError('BUSY', '服务繁忙，请稍后再试', 429);
        }
        query('INSERT INTO users VALUES (?, ?) ON CONFLICT(identity) DO NOTHING').run(crypto.randomUUID(), identity);
        const { id } = query('SELECT id FROM users WHERE identity = ?').get(identity);
        const token = secret(), expires = now + 3600000;
        query('INSERT INTO sessions(token_hash,user_id,expires) VALUES (?,?,?)').run(digest(token), id, expires);
        db.exec('COMMIT');
        return { token, userId: id, expires };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    session(token) {
      return query('SELECT user_id AS userId, token_hash AS tokenHash FROM sessions WHERE token_hash=? AND expires>?')
        .get(digest(token), Date.now());
    },
    reserveAge(tokenHash) {
      return query('UPDATE sessions SET age_requests=age_requests+1 WHERE token_hash=? AND age_requests<10').run(tokenHash).changes === 1;
    },
    saveReport(userId, report) {
      const { photoEvidence, ...content } = report;
      query('INSERT INTO reports VALUES (?,?,?,?)').run(userId, report.id, report.createdAt, JSON.stringify(content));
    },
    listReports(userId) {
      return query(`SELECT id, created_at AS createdAt, json_extract(content,'$.date') AS date,
        json_extract(content,'$.profile') AS profile FROM reports WHERE user_id=? ORDER BY created_at DESC, id`)
        .all(userId).map(row => ({ ...row, profile: JSON.parse(row.profile), mode: 'ai', accountReport: true }));
    },
    report(userId, id) {
      const row = query('SELECT content FROM reports WHERE user_id=? AND id=?').get(userId, id);
      if (!row) throw new ApiError('NOT_FOUND', '报告不存在或已删除', 404);
      return JSON.parse(row.content);
    },
    editReport(userId, id, field, value) {
      const result = query('UPDATE reports SET content=json_set(content, ?, json(?)) WHERE user_id=? AND id=?')
        .run('$.' + field, JSON.stringify(value), userId, id);
      if (!result.changes) throw new ApiError('NOT_FOUND', '报告不存在或已删除', 404);
    },
    removeReport(userId, id) {
      query('DELETE FROM reports WHERE user_id=? AND id=?').run(userId, id);
    },
    document(userId, kind) {
      const row = query('SELECT revision,mutation,content FROM user_documents WHERE user_id=? AND kind=?').get(userId, kind);
      return row ? { revision: row.revision, mutation: row.mutation, value: shopDocument(kind, JSON.parse(row.content)) } : { revision: 0, value: null };
    },
    putDocument(userId, kind, { revision, mutation, value }) {
      const content = JSON.stringify(shopDocument(kind, value));
      const changed = revision === 0
        ? query('INSERT INTO user_documents VALUES (?,?,1,?,?) ON CONFLICT DO NOTHING').run(userId, kind, mutation, content)
        : query('UPDATE user_documents SET revision=revision+1,mutation=?,content=? WHERE user_id=? AND kind=? AND revision=?')
            .run(mutation, content, userId, kind, revision);
      if (!changed.changes) {
        const row = query('SELECT revision,mutation FROM user_documents WHERE user_id=? AND kind=?').get(userId, kind);
        if (row?.mutation === mutation) return { revision: row.revision };
        throw new ApiError('CONFLICT', '其他设备已修改这份数据，请重新加载', 409);
      }
      return { revision: revision + 1 };
    }
  };
}
module.exports = { openDatabase, digest, secret };
