import { Router } from 'express';
import { pool } from '../config/database.js';
import { requireSchoolPermission } from '../middleware/require-school-permission.js';

const router = Router();
const feature = 'literacy.schedules';
const validId = (value) => /^[1-9]\d*$/.test(String(value ?? ''));
const scheduleStatuses = ['Terjadwal', 'Berlangsung', 'Selesai', 'Dibatalkan'];
const realizationStatuses = ['Terlaksana', 'Sebagian', 'Tidak Terlaksana'];

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeSchedule(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Data jadwal tidak valid.' };
  const scheduleType = body.scheduleType;
  const classId = String(body.classId ?? '');
  const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '';
  const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : '';
  const activity = typeof body.activity === 'string' ? body.activity.trim() : '';
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const teacherUserId = body.teacherUserId == null || body.teacherUserId === '' ? null : String(body.teacherUserId);
  const teacherName = typeof body.teacherName === 'string' ? body.teacherName.trim() : '';
  const bookId = body.bookId == null || body.bookId === '' ? null : String(body.bookId);
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const weekday = body.weekday == null || body.weekday === '' ? null : Number(body.weekday);
  const scheduleDate = typeof body.scheduleDate === 'string' && body.scheduleDate ? body.scheduleDate : null;
  const periodStart = typeof body.periodStart === 'string' && body.periodStart ? body.periodStart : null;
  const periodEnd = typeof body.periodEnd === 'string' && body.periodEnd ? body.periodEnd : null;

  if (!['weekly', 'date'].includes(scheduleType)) return { error: 'Tipe jadwal tidak valid.' };
  if (!validId(classId)) return { error: 'Pilih rombel yang valid.' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) || endTime <= startTime) {
    return { error: 'Jam selesai harus lebih besar dari jam mulai.' };
  }
  if (!activity || activity.length > 160 || !location || location.length > 160) {
    return { error: 'Kegiatan dan lokasi wajib diisi, maksimal 160 karakter.' };
  }
  if (teacherName.length > 160 || notes.length > 2000) {
    return { error: 'Nama pendamping maksimal 160 karakter dan catatan maksimal 2.000 karakter.' };
  }
  if (teacherUserId && !validId(teacherUserId)) return { error: 'Guru pendamping tidak valid.' };
  if (bookId && !validId(bookId)) return { error: 'Referensi buku tidak valid.' };
  if (scheduleType === 'weekly' && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || scheduleDate)) {
    return { error: 'Pilih hari untuk jadwal rutin mingguan.' };
  }
  if (scheduleType === 'weekly' && ((periodStart && !validDate(periodStart)) || (periodEnd && !validDate(periodEnd)))) {
    return { error: 'Tanggal awal dan akhir periode rutin harus valid.' };
  }
  if (scheduleType === 'weekly' && Boolean(periodStart) !== Boolean(periodEnd)) {
    return { error: 'Isi kedua tanggal periode rutin atau biarkan keduanya kosong.' };
  }
  if (scheduleType === 'weekly' && periodStart && periodEnd < periodStart) {
    return { error: 'Tanggal akhir periode harus sama atau setelah tanggal awal.' };
  }
  if (scheduleType === 'date' && (weekday !== null || !validDate(scheduleDate))) {
    return { error: 'Pilih tanggal agenda yang valid.' };
  }
  if (scheduleType === 'date' && (periodStart || periodEnd)) return { error: 'Periode hanya berlaku untuk jadwal rutin mingguan.' };

  return { value: {
    classId, scheduleType, weekday: scheduleType === 'weekly' ? weekday : null,
    scheduleDate: scheduleType === 'date' ? scheduleDate : null,
    periodStart: scheduleType === 'weekly' ? periodStart : null,
    periodEnd: scheduleType === 'weekly' ? periodEnd : null,
    startTime, endTime, activity, location, teacherUserId, teacherName, bookId, notes
  } };
}

function dateWithinPeriod(date, periodStart, periodEnd) {
  return (!periodStart || date >= String(periodStart).slice(0, 10))
    && (!periodEnd || date <= String(periodEnd).slice(0, 10));
}

function periodsOverlap(firstStart, firstEnd, secondStart, secondEnd) {
  return (!firstEnd || !secondStart || String(firstEnd) >= String(secondStart))
    && (!secondEnd || !firstStart || String(secondEnd) >= String(firstStart));
}

function occurrencesOverlap(existing, schedule) {
  const start = existing.start_time.slice(0, 5);
  const end = existing.end_time.slice(0, 5);
  if (schedule.startTime >= end || schedule.endTime <= start) return false;
  if (schedule.scheduleType === 'weekly') {
    if (existing.schedule_type === 'weekly') {
      return Number(existing.weekday) === schedule.weekday
        && periodsOverlap(schedule.periodStart, schedule.periodEnd, existing.period_start, existing.period_end);
    }
    const date = String(existing.schedule_date).slice(0, 10);
    return new Date(`${date}T00:00:00Z`).getUTCDay() === schedule.weekday
      && dateWithinPeriod(date, schedule.periodStart, schedule.periodEnd);
  }
  const dateWeekday = new Date(`${schedule.scheduleDate}T00:00:00Z`).getUTCDay();
  return existing.schedule_type === 'weekly'
    ? Number(existing.weekday) === dateWeekday
      && dateWithinPeriod(schedule.scheduleDate, existing.period_start, existing.period_end)
    : String(existing.schedule_date).slice(0, 10) === schedule.scheduleDate;
}

async function findLocationConflict(connection, schoolId, schedule, excludeId = null) {
  const [rows] = await connection.execute(
    `SELECT id, activity, start_time, end_time, schedule_type, weekday, schedule_date, period_start, period_end
     FROM literacy_schedules
     WHERE school_id = ? AND LOWER(TRIM(location)) = LOWER(TRIM(?))
       AND status <> 'Dibatalkan' AND (? IS NULL OR id <> ?)` ,
    [schoolId, schedule.location, excludeId, excludeId]
  );
  return rows.find((row) => occurrencesOverlap(row, schedule)) || null;
}

async function validateRelations(connection, schoolId, schedule) {
  const [classes] = await connection.execute(
    'SELECT id FROM school_classes WHERE id = ? AND school_id = ? LIMIT 1',
    [schedule.classId, schoolId]
  );
  if (!classes[0]) return { error: 'Rombel tidak ditemukan di sekolah ini.', status: 404 };

  let teacherName = schedule.teacherName || null;
  if (schedule.teacherUserId) {
    const [teachers] = await connection.execute(
      `SELECT id, name FROM users WHERE id = ? AND school_id = ? AND status = 'active' LIMIT 1`,
      [schedule.teacherUserId, schoolId]
    );
    if (!teachers[0]) return { error: 'Guru pendamping tidak ditemukan di sekolah ini.', status: 404 };
    teacherName = schedule.teacherName || teachers[0].name;
  }

  if (schedule.bookId) {
    const [books] = await connection.execute(
      'SELECT id FROM books WHERE id = ? AND school_id = ? LIMIT 1',
      [schedule.bookId, schoolId]
    );
    if (!books[0]) return { error: 'Buku tidak ditemukan di sekolah ini.', status: 404 };
  }
  return { teacherName };
}

function scheduleValues(schoolId, schedule, teacherName) {
  return [
    schoolId, schedule.classId, schedule.scheduleType, schedule.weekday, schedule.scheduleDate,
    schedule.periodStart, schedule.periodEnd,
    schedule.startTime, schedule.endTime, schedule.activity, schedule.location,
    schedule.teacherUserId, teacherName, schedule.bookId, schedule.notes
  ];
}

router.get('/meta', requireSchoolPermission(feature, 'view'), async (req, res, next) => {
  try {
    if (req.school.role === 'member') return res.json({ classes: [], books: [], teachers: [] });
    const [[classes], [books], [teachers], [locations]] = await Promise.all([
      pool.execute('SELECT id, class_name FROM school_classes WHERE school_id = ? ORDER BY class_name', [req.school.id]),
      pool.execute('SELECT id, title FROM books WHERE school_id = ? ORDER BY title LIMIT 500', [req.school.id]),
      pool.execute(
        `SELECT id, name FROM users
         WHERE school_id = ? AND status = 'active' AND role IN ('admin', 'kepsek', 'kapus')
         ORDER BY name LIMIT 250`,
        [req.school.id]
      ),
      pool.execute('SELECT DISTINCT location FROM literacy_schedules WHERE school_id = ? ORDER BY location LIMIT 100', [req.school.id])
    ]);
    return res.json({
      classes: classes.map((item) => ({ ...item, id: String(item.id) })),
      books: books.map((item) => ({ ...item, id: String(item.id) })),
      teachers: teachers.map((item) => ({ ...item, id: String(item.id) })),
      locations: locations.map((item) => item.location)
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/books/:bookId', requireSchoolPermission(feature, 'view'), async (req, res, next) => {
  const bookId = String(req.params.bookId);
  if (!validId(bookId)) return res.status(400).json({ message: 'ID buku tidak valid.' });
  try {
    const [books] = await pool.execute(
      `SELECT b.id, b.title, b.kode_buku, b.nomor_induk, b.isbn, b.year, b.description, b.synopsis,
              (SELECT COUNT(*) FROM book_items bi
               WHERE bi.school_id = b.school_id AND bi.book_id = b.id AND bi.status = 'Tersedia'
                 AND NOT EXISTS (
                   SELECT 1 FROM loans l
                   WHERE l.school_id = bi.school_id AND l.book_item_id = bi.id
                     AND l.status IN ('Pending', 'Borrowed')
                 )) AS available_count,
              author.name AS author_name, publisher.name AS publisher_name
       FROM books b
       LEFT JOIN master_categories author ON author.school_id = b.school_id AND author.id = b.author_id
       LEFT JOIN master_categories publisher ON publisher.school_id = b.school_id AND publisher.id = b.publisher_id
       WHERE b.id = ? AND b.school_id = ? LIMIT 1`,
      [bookId, req.school.id]
    );
    if (!books[0]) return res.status(404).json({ message: 'Buku tidak ditemukan di sekolah ini.' });
    return res.json({ book: { ...books[0], id: String(books[0].id) } });
  } catch (error) {
    return next(error);
  }
});

router.get('/', requireSchoolPermission(feature, 'view'), async (req, res, next) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
  const weekday = typeof req.query.weekday === 'string' ? req.query.weekday : '';
  const scheduleDate = typeof req.query.date === 'string' ? req.query.date : '';
  const location = typeof req.query.location === 'string' ? req.query.location.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  if (search.length > 100) return res.status(400).json({ message: 'Pencarian maksimal 100 karakter.' });
  if (classId && !validId(classId)) return res.status(400).json({ message: 'Filter rombel tidak valid.' });
  if (weekday && (!/^[0-6]$/.test(weekday))) return res.status(400).json({ message: 'Filter hari tidak valid.' });
  if (scheduleDate && !validDate(scheduleDate)) return res.status(400).json({ message: 'Filter tanggal tidak valid.' });
  if (location.length > 160) return res.status(400).json({ message: 'Filter lokasi maksimal 160 karakter.' });
  if (status && !scheduleStatuses.includes(status)) return res.status(400).json({ message: 'Filter status tidak valid.' });

  try {
    const conditions = ['ls.school_id = ?'];
    const values = [req.school.id];
    if (req.school.role === 'member') {
      conditions.push(`ls.class_id IN (
        SELECT c.id FROM school_classes c
        JOIN users current_user ON current_user.school_id = c.school_id
        WHERE current_user.school_id = ? AND current_user.id = ?
          AND TRIM(c.class_name) = TRIM(current_user.rombel)
      )`);
      values.push(req.school.id, req.school.userId);
    } else {
      if (classId) {
        conditions.push('ls.class_id = ?');
        values.push(classId);
      }
    }
    if (weekday) {
      conditions.push(`((ls.schedule_type = 'weekly' AND ls.weekday = ?)
        OR (ls.schedule_type = 'date' AND CAST(strftime('%w', ls.schedule_date) AS INTEGER) = ?))`);
      values.push(Number(weekday), Number(weekday));
    }
    if (scheduleDate) {
      conditions.push(`((ls.schedule_type = 'date' AND ls.schedule_date = ?)
        OR (ls.schedule_type = 'weekly' AND ls.weekday = CAST(strftime('%w', ?) AS INTEGER)))`);
      values.push(scheduleDate, scheduleDate);
    }
    if (status) {
      conditions.push('ls.status = ?');
      values.push(status);
    }
    if (location) {
      conditions.push('LOWER(TRIM(ls.location)) = LOWER(TRIM(?))');
      values.push(location);
    }
    if (search) {
      conditions.push('(ls.activity LIKE ? OR ls.location LIKE ? OR ls.teacher_name LIKE ? OR c.class_name LIKE ? OR b.title LIKE ?)');
      values.push(...Array(5).fill(`%${search}%`));
    }
    const [rows] = await pool.execute(
            `SELECT ls.id, ls.class_id, ls.schedule_type, ls.weekday, ls.schedule_date,
              ls.period_start, ls.period_end,
              ls.start_time, ls.end_time, ls.activity, ls.location, ls.teacher_user_id,
              ls.teacher_name, ls.book_id, ls.notes, ls.realization_status, ls.attendance_count,
              ls.realization_notes, ls.status, ls.created_at, ls.updated_at,
              c.class_name, b.title AS book_title
       FROM literacy_schedules ls
       JOIN school_classes c ON c.school_id = ls.school_id AND c.id = ls.class_id
       LEFT JOIN books b ON b.school_id = ls.school_id AND b.id = ls.book_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY CASE WHEN ls.schedule_type = 'weekly' THEN ls.weekday
         ELSE CAST(strftime('%w', ls.schedule_date) AS INTEGER) END,
         ls.start_time, ls.id LIMIT 500`,
      values
    );
    return res.json({ schedules: rows.map((row) => ({
      ...row,
      id: String(row.id),
      class_id: String(row.class_id),
      teacher_user_id: row.teacher_user_id == null ? null : String(row.teacher_user_id),
      book_id: row.book_id == null ? null : String(row.book_id),
      weekday: row.weekday == null ? null : Number(row.weekday)
    })) });
  } catch (error) {
    return next(error);
  }
});

router.post('/', requireSchoolPermission(feature, 'edit'), async (req, res, next) => {
  const normalized = normalizeSchedule(req.body);
  if (normalized.error) return res.status(400).json({ message: normalized.error });
  const schedule = normalized.value;
  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const relations = await validateRelations(connection, req.school.id, schedule);
    if (relations.error) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(relations.status).json({ message: relations.error });
    }
    const conflict = await findLocationConflict(connection, req.school.id, schedule);
    if (conflict) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({ message: `Slot ${schedule.location} bentrok dengan “${conflict.activity}” pukul ${conflict.start_time.slice(0, 5)}–${conflict.end_time.slice(0, 5)}.` });
    }
    const [result] = await connection.execute(
      `INSERT INTO literacy_schedules (
        school_id, class_id, schedule_type, weekday, schedule_date, period_start, period_end,
        start_time, end_time,
        activity, location, teacher_user_id, teacher_name, book_id, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      scheduleValues(req.school.id, schedule, relations.teacherName)
    );
    await connection.commit();
    transactionStarted = false;
    return res.status(201).json({ id: String(result.insertId), message: 'Jadwal literasi berhasil ditambahkan.' });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    return next(error);
  } finally {
    connection?.release();
  }
});

router.put('/:id', requireSchoolPermission(feature, 'edit'), async (req, res, next) => {
  const id = String(req.params.id);
  if (!validId(id)) return res.status(400).json({ message: 'ID jadwal tidak valid.' });
  const normalized = normalizeSchedule(req.body);
  if (normalized.error) return res.status(400).json({ message: normalized.error });
  const schedule = normalized.value;
  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    const [existing] = await connection.execute(
      'SELECT id FROM literacy_schedules WHERE id = ? AND school_id = ? LIMIT 1',
      [id, req.school.id]
    );
    if (!existing[0]) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ message: 'Jadwal tidak ditemukan.' });
    }
    const relations = await validateRelations(connection, req.school.id, schedule);
    if (relations.error) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(relations.status).json({ message: relations.error });
    }
    const conflict = await findLocationConflict(connection, req.school.id, schedule, id);
    if (conflict) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({ message: `Slot ${schedule.location} bentrok dengan “${conflict.activity}” pukul ${conflict.start_time.slice(0, 5)}–${conflict.end_time.slice(0, 5)}.` });
    }
    await connection.execute(
      `UPDATE literacy_schedules SET class_id = ?, schedule_type = ?, weekday = ?, schedule_date = ?,
        period_start = ?, period_end = ?, start_time = ?, end_time = ?, activity = ?, location = ?, teacher_user_id = ?, teacher_name = ?,
        book_id = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND school_id = ?`,
      [schedule.classId, schedule.scheduleType, schedule.weekday, schedule.scheduleDate,
        schedule.periodStart, schedule.periodEnd,
        schedule.startTime, schedule.endTime, schedule.activity, schedule.location,
        schedule.teacherUserId, relations.teacherName, schedule.bookId, schedule.notes, id, req.school.id]
    );
    await connection.commit();
    transactionStarted = false;
    return res.json({ message: 'Jadwal literasi berhasil diperbarui.' });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    return next(error);
  } finally {
    connection?.release();
  }
});

router.patch('/:id/status', requireSchoolPermission(feature, 'edit'), async (req, res, next) => {
  const id = String(req.params.id);
  const status = req.body?.status;
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const hasRealizationStatus = Object.hasOwn(body, 'realizationStatus');
  const hasAttendanceCount = Object.hasOwn(body, 'attendanceCount');
  const hasRealizationNotes = Object.hasOwn(req.body || {}, 'realizationNotes');
  const realizationStatus = body.realizationStatus;
  const attendanceCount = body.attendanceCount == null || body.attendanceCount === '' ? null : Number(body.attendanceCount);
  const realizationNotes = typeof req.body?.realizationNotes === 'string' ? req.body.realizationNotes.trim() : '';
  if (!validId(id)) return res.status(400).json({ message: 'ID jadwal tidak valid.' });
  if (!scheduleStatuses.includes(status)) return res.status(400).json({ message: 'Status jadwal tidak valid.' });
  const hasRealization = hasRealizationStatus || hasAttendanceCount || hasRealizationNotes;
  if (hasRealization && status !== 'Selesai') {
    return res.status(400).json({ message: 'Data realisasi hanya dapat disimpan saat jadwal berstatus Selesai.' });
  }
  if (hasRealizationStatus && !realizationStatuses.includes(realizationStatus)) {
    return res.status(400).json({ message: 'Status realisasi tidak valid.' });
  }
  if (hasAttendanceCount && attendanceCount !== null
      && (!Number.isSafeInteger(attendanceCount) || attendanceCount < 0 || attendanceCount > 10000)) {
    return res.status(400).json({ message: 'Jumlah siswa hadir harus berupa angka antara 0 dan 10.000.' });
  }
  if (hasRealizationNotes && (typeof req.body.realizationNotes !== 'string' || realizationNotes.length > 2000)) {
    return res.status(400).json({ message: 'Ringkasan sesi maksimal 2.000 karakter.' });
  }
  try {
    const [result] = await pool.execute(
      `UPDATE literacy_schedules SET status = ?,
         realization_status = CASE WHEN ? = 1 THEN ? ELSE realization_status END,
         attendance_count = CASE WHEN ? = 1 THEN ? ELSE attendance_count END,
         realization_notes = CASE WHEN ? = 1 THEN ? ELSE realization_notes END,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND school_id = ?`,
      [status,
        Number(hasRealizationStatus), realizationStatus || null,
        Number(hasAttendanceCount), attendanceCount,
        Number(hasRealizationNotes), realizationNotes || null,
        id, req.school.id]
    );
    if (!result.affectedRows) {
      const [rows] = await pool.execute('SELECT id FROM literacy_schedules WHERE id = ? AND school_id = ? LIMIT 1', [id, req.school.id]);
      if (!rows[0]) return res.status(404).json({ message: 'Jadwal tidak ditemukan.' });
    }
    return res.json({ message: 'Status jadwal berhasil diperbarui.' });
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', requireSchoolPermission(feature, 'delete'), async (req, res, next) => {
  const id = String(req.params.id);
  if (!validId(id)) return res.status(400).json({ message: 'ID jadwal tidak valid.' });
  try {
    const [result] = await pool.execute(
      'DELETE FROM literacy_schedules WHERE id = ? AND school_id = ?',
      [id, req.school.id]
    );
    if (!result.affectedRows) return res.status(404).json({ message: 'Jadwal tidak ditemukan.' });
    return res.json({ message: 'Jadwal literasi berhasil dihapus.' });
  } catch (error) {
    return next(error);
  }
});

export default router;