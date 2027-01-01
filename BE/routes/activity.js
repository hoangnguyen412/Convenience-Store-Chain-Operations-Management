const { get, post, all, managers, txt } = require('./work');
get('/activity', managers, async ({ rows, store, q }) => ({
  events: await rows(
    `SELECT l.id,l.created_at,u.full_name,l.action,s.name branch,l.details
 FROM audit_logs l LEFT JOIN users u ON l.user_id=u.id LEFT JOIN stores s ON s.id=l.store_id
 WHERE ($1::int IS NULL OR l.store_id=$1) AND ($2::date IS NULL OR l.created_at>=$2)
 AND ($3::date IS NULL OR l.created_at<$3::date+1)
 AND ($4::text IS NULL OR l.action ILIKE '%'||$4||'%')
 AND ($5::text IS NULL OR u.full_name ILIKE '%'||$5||'%')
 ORDER BY l.id DESC LIMIT 500`,
    [store(), q.from || null, q.to || null, q.module || null, q.employee || null],
  ),
}));
get('/notifications', all, async ({ rows, u, store }) => {
  const messages = await rows(
    `WITH messages AS (
 SELECT i.store_id, 'stock:'||i.store_id||':'||i.product_id||':'||i.available AS key,
 CASE WHEN i.available=0 THEN 'Sold out' ELSE 'Low stock' END kind, p.name||' · '||i.available||' left' message
 FROM stock_levels i JOIN products p ON i.product_id=p.id
 WHERE p.active AND p.base_id IS NULL AND i.available<=i.threshold
 UNION ALL SELECT l.store_id,'expiry:'||l.id||':'||current_date,CASE WHEN l.expiry<current_date THEN 'Expired' ELSE 'Expiring soon' END,p.name||' · '||l.code||' · '||l.expiry FROM lots l JOIN products p ON p.id=l.product_id WHERE l.remaining>0 AND l.expiry<=current_date+7
 UNION ALL SELECT store_id,'purchase:'||id,'Approval','Purchase order #'||id FROM purchases WHERE state='pending' AND $2='admin'
 UNION ALL SELECT o.store_id,'return:'||r.id,'Approval','Refund request #'||r.id FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.state='pending' AND $2<>'staff'
 UNION ALL SELECT store_id,'cash:'||id,'Cash discrepancy','Register '||register||' · '||(counted-expected)||' VND' FROM shifts WHERE counted<>expected AND $2<>'staff'
 )
 SELECT m.*,s.name branch,r.read_at FROM messages m JOIN stores s ON s.id=m.store_id LEFT JOIN notification_reads r ON r.alert_key=m.key AND r.user_id=$3
 WHERE ($1::int IS NULL OR m.store_id=$1) AND s.is_active ORDER BY r.read_at NULLS FIRST,m.kind,m.key`,
    [store(), u.role, u.id],
  );
  return { messages, unread: messages.filter((x) => !x.read_at).length };
});
post('/notifications', all, async ({ rows, b, u }) => {
  const keys = (Array.isArray(b.keys) ? b.keys : [b.key]).slice(0, 5000).map((k) => txt(k));
  await rows(
    'INSERT INTO notification_reads(user_id,alert_key) SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING',
    [u.id, keys],
  );
});
