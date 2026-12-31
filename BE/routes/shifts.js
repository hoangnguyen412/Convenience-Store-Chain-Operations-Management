const { get, post, all, managers, amount, positive, txt, fail } = require('./work');
const totals = `SELECT s.*,u.full_name cashier,b.name branch,
 coalesce((SELECT sum(total_amount) FROM orders WHERE shift_id=s.id AND method='cash'),0)::bigint sales,
 coalesce((SELECT sum(amount) FROM returns WHERE shift_id=s.id),0)::bigint refunds,
 coalesce((SELECT sum(amount) FROM cash_entries WHERE shift_id=s.id),0)::bigint entries
 FROM shifts s JOIN users u ON u.id=s.user_id JOIN stores b ON b.id=s.store_id`;
get('/shifts', all, async ({ store, rows, u }) => {
  const filter = [store(), u.role === 'staff' ? u.id : null];
  return {
    staff: await rows(
      'SELECT id,full_name name FROM users WHERE is_active AND ($1::int IS NULL OR store_id=$1) AND ($2::int IS NULL OR id=$2)',
      filter,
    ),
    shifts: (
      await rows(
        totals +
          ' WHERE ($1::int IS NULL OR s.store_id=$1) AND ($2::int IS NULL OR s.user_id=$2) ORDER BY s.id DESC LIMIT 250',
        filter,
      )
    ).map((s) => ({
      ...s,
      expected: s.expected ?? +s.opening + Number(s.sales) + Number(s.entries) - s.refunds,
      difference: s.closed_at ? s.counted - s.expected : null,
    })),
    entries: await rows(
      'SELECT e.* FROM cash_entries e JOIN shifts s ON s.id=e.shift_id WHERE ($1::int IS NULL OR s.store_id=$1) AND ($2::int IS NULL OR s.user_id=$2) ORDER BY e.id DESC LIMIT 200',
      filter,
    ),
    me: u.id,
  };
});
post('/schedule', managers, async ({ b, branch, one, log }) => {
  const s = branch(b.store_id);
  const shift = await one(
    'INSERT INTO shifts(store_id,user_id,register,planned_start,planned_end) SELECT $1,id,$3,$4,$5 FROM users WHERE id=$2 AND is_active AND (store_id=$1 OR store_id IS NULL) RETURNING id',
    [s, positive(b.user_id), txt(b.register), b.planned_start, b.planned_end],
  );
  await log('shift.scheduled', shift, s);
  return shift;
});
post('/shifts', all, async ({ u, b, branch, one, log }) => {
  if (!b.id) {
    const s = branch(b.store_id);
    const r = await one(
      'INSERT INTO shifts(user_id,store_id,register,opened_at,opening) VALUES($1,$2,$3,now(),$4) RETURNING id',
      [u.id, s, txt(b.register), amount(b.opening)],
    );
    await log('shift.opened', r, s);
    return r;
  }
  const t = await one('SELECT * FROM shifts WHERE id=$1 AND user_id=$2 AND closed_at IS NULL FOR UPDATE', [
    positive(b.id),
    u.id,
  ]);
  branch(t.store_id);
  if (!t.opened_at)
    return one('UPDATE shifts SET opening=$1,opened_at=now() WHERE id=$2 RETURNING id', [
      amount(b.opening),
      t.id,
    ]);
  if (b.action === 'entry')
    return one('INSERT INTO cash_entries(shift_id,amount,reason) VALUES($1,$2,$3) RETURNING id', [
      t.id,
      positive(b.amount) * (b.direction === 'out' ? -1 : 1),
      txt(b.reason),
    ]);
  if (b.action !== 'close') fail(409, 'Invalid shift action');
  const r = await one(totals + ' WHERE s.id=$1', [t.id]);
  const expected = r.opening + Number(r.sales) + Number(r.entries) - r.refunds;
  const counted = amount(b.counted);
  if (counted !== expected && !b.notes) fail(400, 'Explain the discrepancy before closing');
  await log('shift.closed', { id: t.id, expected, counted }, r.store_id);
  return one(
    'UPDATE shifts SET counted=$1,expected=$2,notes=$3,closed_at=now() WHERE id=$4 RETURNING id,expected,counted',
    [counted, expected, b.notes, t.id],
  );
});
