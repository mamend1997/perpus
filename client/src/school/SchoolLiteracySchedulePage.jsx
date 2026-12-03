import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen, CalendarDays, ChevronLeft, ChevronRight, Clock3, Copy, ExternalLink, Grid2X2, List, LoaderCircle,
  MapPin, Pencil, Plus, Search, Trash2, X
} from 'lucide-react';
import {
  createLiteracySchedule, deleteLiteracySchedule, fetchLiteracyScheduleBook, fetchLiteracyScheduleOptions,
  fetchLiteracySchedules, updateLiteracySchedule, updateLiteracyScheduleStatus
} from './schoolLiteracyScheduleApi.js';
import './school-literacy-schedule.css';

const weekdays = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const statusOptions = ['Terjadwal', 'Berlangsung', 'Selesai', 'Dibatalkan'];
const emptyForm = () => ({
  scheduleType: 'weekly', weekday: String(new Date().getDay()), scheduleDate: localDateValue(new Date()),
  periodStart: '', periodEnd: '',
  startTime: '09:00', endTime: '10:00', classId: '', activity: '', location: 'Ruang Baca Perpustakaan',
  teacherMode: 'external', teacherUserId: '', teacherName: '', bookId: '', notes: ''
});

function localDateValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDate(value, options = { dateStyle: 'medium' }) {
  if (!value) return '—';
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('id-ID', options).format(date);
}

function getWeekStart(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

function isScheduleOnDate(schedule, date) {
  const dateValue = localDateValue(date);
  if (schedule.schedule_type === 'weekly') {
    return Number(schedule.weekday) === date.getDay()
      && dateWithinPeriod(dateValue, String(schedule.period_start || '').slice(0, 10), String(schedule.period_end || '').slice(0, 10));
  }
  return String(schedule.schedule_date).slice(0, 10) === dateValue;
}

function statusForToday(schedule, today) {
  if (schedule.status !== 'Terjadwal' || !isScheduleOnDate(schedule, today)) return schedule.status;
  const now = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
  return now >= schedule.start_time?.slice(0, 5) && now < schedule.end_time?.slice(0, 5)
    ? 'Berlangsung'
    : schedule.status;
}

function overlapsTime(firstStart, firstEnd, secondStart, secondEnd) {
  return firstStart < secondEnd && firstEnd > secondStart;
}

function dateWithinPeriod(date, periodStart, periodEnd) {
  return (!periodStart || date >= periodStart) && (!periodEnd || date <= periodEnd);
}

function periodsOverlap(firstStart, firstEnd, secondStart, secondEnd) {
  return (!firstEnd || !secondStart || firstEnd >= String(secondStart).slice(0, 10))
    && (!secondEnd || !firstStart || secondEnd >= firstStart);
}

function LiteracyScheduleForm({ value, options, schedules, saving, error, closing, onChange, onClose, onOpenBook, onSubmit }) {
  const warning = schedules.find((schedule) => (
    schedule.id !== value.id && schedule.status !== 'Dibatalkan'
    && schedule.location.trim().toLocaleLowerCase('id-ID') === value.location.trim().toLocaleLowerCase('id-ID')
    && overlapsTime(value.startTime, value.endTime, schedule.start_time.slice(0, 5), schedule.end_time.slice(0, 5))
    && (value.scheduleType === 'weekly'
      ? schedule.schedule_type === 'weekly'
        ? Number(value.weekday) === Number(schedule.weekday)
          && periodsOverlap(value.periodStart, value.periodEnd, schedule.period_start, schedule.period_end)
        : new Date(`${String(schedule.schedule_date).slice(0, 10)}T00:00:00`).getDay() === Number(value.weekday)
          && dateWithinPeriod(String(schedule.schedule_date).slice(0, 10), value.periodStart, value.periodEnd)
      : schedule.schedule_type === 'date'
        ? value.scheduleDate === String(schedule.schedule_date).slice(0, 10)
        : new Date(`${value.scheduleDate}T00:00:00`).getDay() === Number(schedule.weekday)
          && dateWithinPeriod(value.scheduleDate, String(schedule.period_start || '').slice(0, 10), String(schedule.period_end || '').slice(0, 10)))
  ));

  function setField(name, fieldValue) {
    onChange((previous) => ({ ...previous, [name]: fieldValue }));
  }

  function selectTeacher(id) {
    const teacher = options.teachers.find((item) => String(item.id) === id);
    onChange((previous) => ({
      ...previous,
      teacherUserId: id,
      teacherName: teacher?.name || ''
    }));
  }

  function setTeacherMode(teacherMode) {
    onChange((previous) => ({
      ...previous,
      teacherMode,
      teacherUserId: teacherMode === 'registered' ? previous.teacherUserId : '',
      teacherName: teacherMode === 'external' ? previous.teacherName : ''
    }));
  }

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  return createPortal((
    <div className={`literacy-modal-backdrop${closing ? ' is-closing' : ''}`} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className={`literacy-modal${closing ? ' is-closing' : ''}`} role="dialog" aria-modal="true" aria-labelledby="literacy-form-title">
        <header className="literacy-modal-header">
          <div><h2 id="literacy-form-title">{value.id ? 'Edit jadwal' : 'Tambah jadwal literasi'}</h2></div>
          <button type="button" className="literacy-icon-button" onClick={onClose} aria-label="Tutup"><X size={18} /></button>
        </header>
        <form className="literacy-form" onSubmit={onSubmit}>
          <div className="literacy-form-scroll">
            <div className="literacy-type-switch" role="group" aria-label="Tipe jadwal">
              <button type="button" aria-pressed={value.scheduleType === 'weekly'} className={value.scheduleType === 'weekly' ? 'active' : ''} onClick={() => setField('scheduleType', 'weekly')}>Rutin Mingguan</button>
              <button type="button" aria-pressed={value.scheduleType === 'date'} className={value.scheduleType === 'date' ? 'active' : ''} onClick={() => setField('scheduleType', 'date')}>Agenda Tanggal Tertentu</button>
            </div>
            <div className="literacy-form-grid">
              <label className="literacy-field literacy-field-wide">
                <span>Rombel / kelas <b>*</b></span>
                <select required value={value.classId} onChange={(event) => setField('classId', event.target.value)}>
                  <option value="">Pilih rombel</option>
                  {options.classes.map((item) => <option key={item.id} value={item.id}>{item.class_name}</option>)}
                </select>
              </label>
              {value.scheduleType === 'weekly' ? (
                <>
                  <label className="literacy-field"><span>Hari <b>*</b></span><select value={value.weekday} onChange={(event) => setField('weekday', event.target.value)}>
                    {weekdays.slice(1).concat(weekdays[0]).map((day) => <option key={day} value={weekdays.indexOf(day)}>{day}</option>)}
                  </select></label>
                  <label className="literacy-field"><span>Awal periode <small>(opsional)</small></span><input type="date" value={value.periodStart} onChange={(event) => setField('periodStart', event.target.value)} /></label>
                  <label className="literacy-field"><span>Akhir periode <small>(opsional)</small></span><input type="date" min={value.periodStart || undefined} value={value.periodEnd} onChange={(event) => setField('periodEnd', event.target.value)} /></label>
                </>
              ) : (
                <label className="literacy-field"><span>Tanggal <b>*</b></span><input type="date" required value={value.scheduleDate} onChange={(event) => setField('scheduleDate', event.target.value)} /></label>
              )}
              <label className="literacy-field"><span>Kegiatan <b>*</b></span><input required maxLength="160" value={value.activity} onChange={(event) => setField('activity', event.target.value)} placeholder="Contoh: Membaca 15 menit" /></label>
              <label className="literacy-field"><span>Jam mulai <b>*</b></span><input required type="time" value={value.startTime} onChange={(event) => setField('startTime', event.target.value)} /></label>
              <label className="literacy-field"><span>Jam selesai <b>*</b></span><input required type="time" value={value.endTime} onChange={(event) => setField('endTime', event.target.value)} /></label>
              <label className="literacy-field"><span>Lokasi <b>*</b></span><input required maxLength="160" value={value.location} onChange={(event) => setField('location', event.target.value)} placeholder="Ruang Baca Perpustakaan" /></label>
              <div className="literacy-field literacy-field-wide">
                <span>Jenis pendamping</span>
                <div className="literacy-companion-switch" role="group" aria-label="Jenis guru pendamping">
                  <button type="button" aria-pressed={value.teacherMode === 'registered'} className={value.teacherMode === 'registered' ? 'active' : ''} onClick={() => setTeacherMode('registered')}>Guru terdaftar</button>
                  <button type="button" aria-pressed={value.teacherMode === 'external'} className={value.teacherMode === 'external' ? 'active' : ''} onClick={() => setTeacherMode('external')}>Pendamping eksternal</button>
                </div>
              </div>
              {value.teacherMode === 'registered' ? (
                <label className="literacy-field"><span>Guru pendamping</span>
                  <select value={value.teacherUserId} onChange={(event) => selectTeacher(event.target.value)}>
                    <option value="">Pilih guru / petugas</option>
                    {options.teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                  </select>
                </label>
              ) : (
                <label className="literacy-field"><span>Nama pendamping eksternal</span><input maxLength="160" value={value.teacherName} onChange={(event) => setField('teacherName', event.target.value)} placeholder="Masukkan nama pendamping" /></label>
              )}
              <label className="literacy-field"><span>Referensi buku</span>
                <select value={value.bookId} onChange={(event) => setField('bookId', event.target.value)}>
                  <option value="">Tanpa referensi buku</option>
                  {options.books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
                </select>
                {value.bookId && <button type="button" className="literacy-book-detail-link" onClick={() => onOpenBook(value.bookId)}><BookOpen size={14} />Lihat detail buku<ExternalLink size={13} /></button>}
              </label>
              <label className="literacy-field literacy-field-wide"><span>Catatan</span><textarea rows="3" maxLength="2000" value={value.notes} onChange={(event) => setField('notes', event.target.value)} placeholder="Keterangan tambahan untuk peserta" /></label>
            </div>
            {value.startTime && value.endTime <= value.startTime && <p className="literacy-alert" role="alert">Jam selesai harus lebih besar dari jam mulai.</p>}
            {value.scheduleType === 'weekly' && Boolean(value.periodStart) !== Boolean(value.periodEnd) && <p className="literacy-alert" role="alert">Isi tanggal awal dan akhir periode, atau kosongkan keduanya.</p>}
            {value.scheduleType === 'weekly' && value.periodStart && value.periodEnd && value.periodEnd < value.periodStart && <p className="literacy-alert" role="alert">Tanggal akhir periode harus sama atau setelah tanggal awal.</p>}
            {warning && <p className="literacy-alert" role="status">Ada jadwal lain di {warning.location}, pukul {warning.start_time.slice(0, 5)}–{warning.end_time.slice(0, 5)}. Pilih slot lain agar tidak bentrok.</p>}
            {error && <p className="literacy-alert" role="alert">{error}</p>}
          </div>
          <footer className="literacy-form-actions">
            <button type="button" className="literacy-button secondary" onClick={onClose}>Batal</button>
            <button type="submit" className="literacy-button primary" disabled={saving || value.endTime <= value.startTime}>
              {saving ? <LoaderCircle size={16} className="literacy-spin" /> : null}{saving ? 'Menyimpan...' : 'Simpan jadwal'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  ), document.body);
}

function ScheduleCompletionDialog({ schedule, status, attendance, value, saving, error, onStatusChange, onAttendanceChange, onChange, onClose, onSubmit }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  return createPortal((
    <div className="literacy-modal-backdrop literacy-secondary-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose();
    }}>
      <section className="literacy-modal literacy-completion-modal" role="dialog" aria-modal="true" aria-labelledby="literacy-completion-title">
        <header className="literacy-modal-header">
          <div><h2 id="literacy-completion-title">Selesaikan jadwal</h2><p>{schedule.activity} · {schedule.class_name}</p></div>
          <button type="button" className="literacy-icon-button" onClick={onClose} disabled={saving} aria-label="Tutup"><X size={18} /></button>
        </header>
        <form className="literacy-form" onSubmit={onSubmit}>
          <div className="literacy-form-scroll">
            <label className="literacy-field"><span>Status realisasi <b>*</b></span>
              <select required value={status} onChange={(event) => onStatusChange(event.target.value)}>
                <option>Terlaksana</option><option>Sebagian</option><option>Tidak Terlaksana</option>
              </select>
            </label>
            <label className="literacy-field"><span>Jumlah siswa hadir / berpartisipasi</span>
              <input type="number" min="0" max="10000" step="1" value={attendance} onChange={(event) => onAttendanceChange(event.target.value)} placeholder="Opsional" />
            </label>
            <label className="literacy-field"><span>Ringkasan kegiatan / bacaan <small>(opsional)</small></span>
              <textarea rows="5" maxLength="2000" value={value} onChange={(event) => onChange(event.target.value)} placeholder="Catat kegiatan yang terlaksana atau tindak lanjut singkat." />
              <small className="literacy-character-count">{value.length.toLocaleString('id-ID')}/2.000 karakter</small>
            </label>
            {error && <p className="literacy-alert" role="alert">{error}</p>}
          </div>
          <footer className="literacy-form-actions">
            <button type="button" className="literacy-button secondary" onClick={onClose} disabled={saving}>Batal</button>
            <button type="submit" className="literacy-button primary" disabled={saving}>
              {saving ? <LoaderCircle size={16} className="literacy-spin" /> : null}{saving ? 'Menyimpan...' : 'Simpan & tandai selesai'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  ), document.body);
}

function LiteracyBookDetailDialog({ detail, onClose }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  const book = detail.book;
  return createPortal((
    <div className="literacy-modal-backdrop literacy-secondary-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="literacy-modal literacy-book-detail-modal" role="dialog" aria-modal="true" aria-labelledby="literacy-book-detail-title">
        <header className="literacy-modal-header">
          <div><span className="literacy-eyebrow">DETAIL KATALOG</span><h2 id="literacy-book-detail-title">{book?.title || (detail.loading ? 'Memuat buku...' : 'Detail buku')}</h2></div>
          <button type="button" className="literacy-icon-button" onClick={onClose} aria-label="Tutup detail"><X size={18} /></button>
        </header>
        <div className="literacy-book-detail-content">
          {detail.loading && <div className="literacy-state"><LoaderCircle size={18} className="literacy-spin" />Memuat detail buku...</div>}
          {detail.error && <p className="literacy-alert" role="alert">{detail.error}</p>}
          {book && <>
            <dl className="literacy-book-detail-grid">
              <div><dt>Nomor induk</dt><dd>{book.nomor_induk || '—'}</dd></div>
              <div><dt>Kode buku</dt><dd>{book.kode_buku || '—'}</dd></div>
              <div><dt>Pengarang</dt><dd>{book.author_name || '—'}</dd></div>
              <div><dt>Penerbit</dt><dd>{book.publisher_name || '—'}</dd></div>
              <div><dt>Tahun terbit</dt><dd>{book.year || '—'}</dd></div>
              <div><dt>ISBN</dt><dd>{book.isbn || '—'}</dd></div>
              <div><dt>Eksemplar tersedia</dt><dd>{Number(book.available_count || 0).toLocaleString('id-ID')}</dd></div>
            </dl>
            {book.description && <section><h3>Deskripsi</h3><p>{book.description}</p></section>}
            {book.synopsis && <section><h3>Sinopsis</h3><p>{book.synopsis}</p></section>}
          </>}
        </div>
        <footer className="literacy-form-actions"><button type="button" className="literacy-button secondary" onClick={onClose}>Tutup</button></footer>
      </section>
    </div>
  ), document.body);
}

export default function SchoolLiteracySchedulePage({ rights, role }) {
  const canManage = role !== 'member' && Boolean(rights?.edit);
  const canDelete = role !== 'member' && Boolean(rights?.delete);
  const [schedules, setSchedules] = useState([]);
  const [options, setOptions] = useState({ classes: [], books: [], teachers: [], locations: [] });
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [weekday, setWeekday] = useState('');
  const [scheduleDate, setScheduleDate] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState('table');
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [form, setForm] = useState(null);
  const [formClosing, setFormClosing] = useState(false);
  const [formError, setFormError] = useState('');
  const [completionTarget, setCompletionTarget] = useState(null);
  const [completionStatus, setCompletionStatus] = useState('Terlaksana');
  const [completionAttendance, setCompletionAttendance] = useState('');
  const [completionNotes, setCompletionNotes] = useState('');
  const [completionError, setCompletionError] = useState('');
  const [completionSaving, setCompletionSaving] = useState(false);
  const [bookDetail, setBookDetail] = useState(null);
  const [today, setToday] = useState(() => new Date());
  const formCloseTimer = useRef(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => window.clearTimeout(formCloseTimer.current), []);

  useEffect(() => {
    if (!canManage) return undefined;
    const controller = new AbortController();
    fetchLiteracyScheduleOptions(controller.signal)
      .then((result) => { if (!controller.signal.aborted) setOptions(result); })
      .catch((fetchError) => { if (!controller.signal.aborted) setError(fetchError.message); });
    return () => controller.abort();
  }, [canManage]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    fetchLiteracySchedules({ search, classId, weekday, date: scheduleDate, location: locationFilter, status, signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setSchedules(result.schedules || []); })
      .catch((fetchError) => { if (!controller.signal.aborted) setError(fetchError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [search, classId, weekday, scheduleDate, locationFilter, status, refreshKey]);

  const sortedSchedules = useMemo(() => [...schedules].sort((a, b) => {
    const aDay = a.schedule_type === 'weekly' ? Number(a.weekday) : new Date(`${a.schedule_date}T00:00:00`).getDay();
    const bDay = b.schedule_type === 'weekly' ? Number(b.weekday) : new Date(`${b.schedule_date}T00:00:00`).getDay();
    return aDay - bDay || a.start_time.localeCompare(b.start_time);
  }), [schedules]);
  const weeklyTimeSlots = useMemo(() => {
    const slots = new Set(sortedSchedules.map((schedule) => schedule.start_time.slice(0, 5)));
    for (let hour = 7; hour <= 17; hour += 1) slots.add(`${String(hour).padStart(2, '0')}:00`);
    return [...slots].sort();
  }, [sortedSchedules]);
  const locationOptions = [...new Set([...(options.locations || []), ...schedules.map((schedule) => schedule.location)])]
    .filter(Boolean)
    .sort((first, second) => first.localeCompare(second, 'id-ID'));

  function openNewForm(initialValues = {}) {
    window.clearTimeout(formCloseTimer.current);
    setFormClosing(false);
    setForm({ ...emptyForm(), classId: options.classes[0] ? String(options.classes[0].id) : '', ...initialValues });
    setFormError('');
  }

  function closeForm() {
    if (!form || formClosing) return;
    setFormClosing(true);
    formCloseTimer.current = window.setTimeout(() => {
      setForm(null);
      setFormClosing(false);
    }, 170);
  }

  function openEditForm(schedule) {
    window.clearTimeout(formCloseTimer.current);
    setFormClosing(false);
    setForm({
      id: schedule.id,
      scheduleType: schedule.schedule_type,
      weekday: String(schedule.weekday ?? new Date(`${schedule.schedule_date}T00:00:00`).getDay()),
      scheduleDate: String(schedule.schedule_date || localDateValue(new Date())).slice(0, 10),
      periodStart: String(schedule.period_start || '').slice(0, 10),
      periodEnd: String(schedule.period_end || '').slice(0, 10),
      startTime: schedule.start_time.slice(0, 5), endTime: schedule.end_time.slice(0, 5),
      classId: String(schedule.class_id), activity: schedule.activity, location: schedule.location,
      teacherMode: schedule.teacher_user_id ? 'registered' : 'external',
      teacherUserId: schedule.teacher_user_id ? String(schedule.teacher_user_id) : '',
      teacherName: schedule.teacher_name || '', bookId: schedule.book_id ? String(schedule.book_id) : '', notes: schedule.notes || ''
    });
    setFormError('');
  }

  function duplicateSchedule(schedule) {
    const sourceDate = schedule.schedule_type === 'date'
      ? String(schedule.schedule_date).slice(0, 10)
      : localDateValue(new Date());
    const nextDate = new Date(`${sourceDate}T00:00:00`);
    nextDate.setDate(nextDate.getDate() + 1);
    const nextDateValue = localDateValue(nextDate);
    openNewForm({
      scheduleType: schedule.schedule_type,
      weekday: schedule.schedule_type === 'weekly'
        ? String((Number(schedule.weekday) + 1) % 7)
        : String(new Date(`${nextDateValue}T00:00:00`).getDay()),
      scheduleDate: nextDateValue,
      periodStart: String(schedule.period_start || '').slice(0, 10),
      periodEnd: String(schedule.period_end || '').slice(0, 10),
      startTime: schedule.start_time.slice(0, 5),
      endTime: schedule.end_time.slice(0, 5),
      classId: String(schedule.class_id),
      activity: schedule.activity,
      location: schedule.location,
      teacherMode: schedule.teacher_user_id ? 'registered' : 'external',
      teacherUserId: schedule.teacher_user_id ? String(schedule.teacher_user_id) : '',
      teacherName: schedule.teacher_name || '',
      bookId: schedule.book_id ? String(schedule.book_id) : '',
      notes: schedule.notes || ''
    });
  }

  async function saveSchedule(event) {
    event.preventDefault();
    if (!form) return;
    if (form.endTime <= form.startTime) {
      setFormError('Jam selesai harus lebih besar dari jam mulai.');
      return;
    }
    if (form.scheduleType === 'weekly' && Boolean(form.periodStart) !== Boolean(form.periodEnd)) {
      setFormError('Isi tanggal awal dan akhir periode, atau kosongkan keduanya.');
      return;
    }
    if (form.scheduleType === 'weekly' && form.periodStart && form.periodEnd && form.periodEnd < form.periodStart) {
      setFormError('Tanggal akhir periode harus sama atau setelah tanggal awal.');
      return;
    }
    setSaving(true);
    setFormError('');
    const payload = {
      scheduleType: form.scheduleType,
      weekday: form.scheduleType === 'weekly' ? Number(form.weekday) : null,
      scheduleDate: form.scheduleType === 'date' ? form.scheduleDate : null,
      periodStart: form.scheduleType === 'weekly' ? form.periodStart || null : null,
      periodEnd: form.scheduleType === 'weekly' ? form.periodEnd || null : null,
      classId: form.classId,
      startTime: form.startTime,
      endTime: form.endTime,
      activity: form.activity,
      location: form.location,
      teacherUserId: form.teacherUserId || null,
      teacherName: form.teacherName,
      bookId: form.bookId || null,
      notes: form.notes
    };
    try {
      if (form.id) await updateLiteracySchedule(form.id, payload);
      else await createLiteracySchedule(payload);
      closeForm();
      setRefreshKey((key) => key + 1);
    } catch (saveError) {
      setFormError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(schedule, nextStatus) {
    if (nextStatus === 'Selesai') {
      setCompletionTarget(schedule);
      setCompletionStatus(schedule.realization_status || 'Terlaksana');
      setCompletionAttendance(schedule.attendance_count == null ? '' : String(schedule.attendance_count));
      setCompletionNotes(schedule.realization_notes || '');
      setCompletionError('');
      return;
    }
    try {
      await updateLiteracyScheduleStatus(schedule.id, nextStatus);
      setRefreshKey((key) => key + 1);
    } catch (statusError) {
      setError(statusError.message);
    }
  }

  async function completeSchedule(event) {
    event.preventDefault();
    if (!completionTarget) return;
    setCompletionSaving(true);
    setCompletionError('');
    try {
      await updateLiteracyScheduleStatus(completionTarget.id, 'Selesai', {
        realizationStatus: completionStatus,
        attendanceCount: completionAttendance === '' ? null : Number(completionAttendance),
        realizationNotes: completionNotes
      });
      setCompletionTarget(null);
      setRefreshKey((key) => key + 1);
    } catch (saveError) {
      setCompletionError(saveError.message);
    } finally {
      setCompletionSaving(false);
    }
  }

  async function openBookDetails(bookId) {
    setBookDetail({ book: null, loading: true, error: '' });
    try {
      const { book } = await fetchLiteracyScheduleBook(bookId);
      setBookDetail({ book, loading: false, error: '' });
    } catch (detailError) {
      setBookDetail({ book: null, loading: false, error: detailError.message });
    }
  }

  function closeBookDetails() {
    setBookDetail(null);
  }

  async function removeSchedule(schedule) {
    if (!window.confirm(`Hapus jadwal “${schedule.activity}”?`)) return;
    try {
      await deleteLiteracySchedule(schedule.id);
      setRefreshKey((key) => key + 1);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  function moveWeek(amount) {
    setWeekStart((previous) => {
      const next = new Date(previous);
      next.setDate(next.getDate() + amount * 7);
      return next;
    });
  }

  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + index);
    return date;
  });
  const weekLabel = `${formatDate(weekDays[0], { day: 'numeric', month: 'short' })} – ${formatDate(weekDays[6], { day: 'numeric', month: 'long', year: 'numeric' })}`;

  return (
    <main className="literacy-page">
      <header className="literacy-page-heading">
        <div><h1>Jadwal Literasi</h1></div>
        {canManage && <button type="button" className="literacy-button primary" onClick={openNewForm}><Plus size={17} />Tambah Jadwal</button>}
      </header>

      {error && <div className="literacy-page-error" role="alert">{error}<button type="button" onClick={() => setError('')} aria-label="Tutup pesan"><X size={15} /></button></div>}

      {canManage && <section className="literacy-toolbar" aria-label="Filter jadwal">
        <label className="literacy-search"><Search size={16} /><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Cari kegiatan, lokasi, guru..." /></label>
        <select aria-label="Filter rombel" value={classId} onChange={(event) => setClassId(event.target.value)}><option value="">Semua rombel</option>{options.classes.map((item) => <option key={item.id} value={item.id}>{item.class_name}</option>)}</select>
        <select aria-label="Filter hari" value={weekday} onChange={(event) => setWeekday(event.target.value)}><option value="">Semua hari</option>{weekdays.slice(1).concat(weekdays[0]).map((day) => <option key={day} value={weekdays.indexOf(day)}>{day}</option>)}</select>
        <label className="literacy-date-filter" aria-label="Filter tanggal"><CalendarDays size={15} /><input aria-label="Pilih tanggal agenda" type="date" value={scheduleDate} onChange={(event) => {
          setScheduleDate(event.target.value);
          if (event.target.value) setWeekStart(getWeekStart(new Date(`${event.target.value}T00:00:00`)));
        }} /></label>
        <select aria-label="Filter lokasi" value={locationFilter} onChange={(event) => setLocationFilter(event.target.value)}><option value="">Semua lokasi</option>{locationOptions.map((location) => <option key={location}>{location}</option>)}</select>
        <select aria-label="Filter status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Semua status</option>{statusOptions.map((item) => <option key={item}>{item}</option>)}</select>
        <div className="literacy-view-switch" role="group" aria-label="Tampilan jadwal">
          <button type="button" className={view === 'table' ? 'active' : ''} onClick={() => setView('table')} aria-label="Tabel jadwal" title="Tabel jadwal"><List size={17} /></button>
          <button type="button" className={view === 'week' ? 'active' : ''} onClick={() => setView('week')} aria-label="Grid mingguan" title="Grid mingguan"><Grid2X2 size={17} /></button>
        </div>
      </section>}

      {!canManage && <section className="literacy-member-heading"><CalendarDays size={20} /><div><b>Agenda rombel Anda</b><span>Jadwal hari ini ditandai agar mudah ditemukan.</span></div></section>}

      {view === 'table' || !canManage ? (
        <section className="literacy-table-wrap">
          {loading ? <div className="literacy-state"><LoaderCircle size={20} className="literacy-spin" />Memuat jadwal...</div> : sortedSchedules.length === 0 ? <div className="literacy-state">Belum ada jadwal literasi yang sesuai.</div> : (
            <div className="literacy-table-scroll"><table className="literacy-table">
              <thead><tr><th>No</th><th>Hari / Tanggal</th><th>Waktu</th><th>Rombel / Kelas</th><th>Kegiatan &amp; Lokasi</th><th>Guru Pendamping</th><th>Status</th>{canManage && <th>Aksi</th>}</tr></thead>
              <tbody>{sortedSchedules.map((schedule, index) => {
                const isToday = isScheduleOnDate(schedule, today);
                const scheduleDay = schedule.schedule_type === 'weekly'
                  ? weekdays[Number(schedule.weekday)]
                  : formatDate(schedule.schedule_date);
                return <tr key={schedule.id} className={isToday ? 'is-today' : ''}>
                  <td>{index + 1}</td>
                  <td><b>{scheduleDay}</b>{isToday && <span className="literacy-today-tag">Hari Ini</span>}{schedule.schedule_type === 'weekly' && <small>Rutin mingguan</small>}{schedule.period_start && schedule.period_end && <small>Periode {formatDate(schedule.period_start)} – {formatDate(schedule.period_end)}</small>}</td>
                  <td className="literacy-time-cell"><Clock3 size={14} />{schedule.start_time.slice(0, 5)}–{schedule.end_time.slice(0, 5)}</td>
                  <td>{schedule.class_name}</td>
                  <td><b>{schedule.activity}</b><small><MapPin size={12} />{schedule.location}</small>{schedule.book_title && <button type="button" className="literacy-book-detail-link" onClick={() => openBookDetails(schedule.book_id)}><BookOpen size={13} />{schedule.book_title}<ExternalLink size={12} /></button>}{schedule.realization_status && <small className="literacy-realization-note"><b>Realisasi:</b> {schedule.realization_status}{schedule.attendance_count == null ? '' : ` · ${schedule.attendance_count} hadir`}</small>}{schedule.realization_notes && <small className="literacy-realization-note">{schedule.realization_notes}</small>}</td>
                  <td>{schedule.teacher_name || '—'}</td>
                  <td><span className={`literacy-status ${statusForToday(schedule, today).toLocaleLowerCase('id-ID').replaceAll(' ', '-')}`}>{statusForToday(schedule, today)}</span></td>
                  {canManage && <td><div className="literacy-row-actions">
                    <button type="button" className="literacy-icon-button" onClick={() => openEditForm(schedule)} title="Edit jadwal" aria-label={`Edit ${schedule.activity}`}><Pencil size={15} /></button>
                    <button type="button" className="literacy-icon-button" onClick={() => duplicateSchedule(schedule)} title="Duplikat jadwal" aria-label={`Duplikat ${schedule.activity}`}><Copy size={15} /></button>
                    <select aria-label={`Ubah status ${schedule.activity}`} value={schedule.status} onChange={(event) => changeStatus(schedule, event.target.value)}>{statusOptions.map((item) => <option key={item}>{item}</option>)}</select>
                    {canDelete && <button type="button" className="literacy-icon-button danger" onClick={() => removeSchedule(schedule)} title="Hapus jadwal" aria-label={`Hapus ${schedule.activity}`}><Trash2 size={15} /></button>}
                  </div></td>}
                </tr>;
              })}</tbody>
            </table></div>
          )}
        </section>
      ) : (
        <section className="literacy-week-panel">
          <header className="literacy-week-heading"><div><span className="literacy-eyebrow">JADWAL MINGGUAN</span><h2>{weekLabel}</h2></div><div className="literacy-week-controls">
            <button type="button" className="literacy-icon-button" onClick={() => moveWeek(-1)} title="Minggu sebelumnya" aria-label="Minggu sebelumnya"><ChevronLeft size={18} /></button>
            <button type="button" className="literacy-button secondary" onClick={() => setWeekStart(getWeekStart(new Date()))}>Hari ini</button>
            <button type="button" className="literacy-icon-button" onClick={() => moveWeek(1)} title="Minggu berikutnya" aria-label="Minggu berikutnya"><ChevronRight size={18} /></button>
          </div></header>
          {loading ? <div className="literacy-state"><LoaderCircle size={20} className="literacy-spin" />Memuat jadwal...</div> : <div className="literacy-week-grid-scroll">
            <div className="literacy-week-grid">
              <div className="literacy-grid-corner">Slot waktu</div>
              {weekDays.map((date) => <div className={`literacy-grid-day${localDateValue(date) === localDateValue(today) ? ' is-today' : ''}`} key={localDateValue(date)}>
                <span>{weekdays[date.getDay()]}</span><b>{date.getDate()}</b>
              </div>)}
              {weeklyTimeSlots.map((timeSlot) => <Fragment key={timeSlot}>
                <div className="literacy-grid-time">{timeSlot}</div>
                {weekDays.map((date) => {
                  const items = sortedSchedules.filter((schedule) => isScheduleOnDate(schedule, date)
                    && schedule.start_time.slice(0, 5) === timeSlot);
                  return <div className="literacy-grid-cell" key={`${timeSlot}-${localDateValue(date)}`}>
                    {items.length ? items.map((schedule) => <article className={`literacy-week-event ${schedule.status === 'Dibatalkan' ? 'cancelled' : ''}`} key={schedule.id}>
                      <small className="literacy-event-time">{schedule.start_time.slice(0, 5)}–{schedule.end_time.slice(0, 5)}</small><strong>{schedule.activity}</strong><span>{schedule.class_name}</span><small><MapPin size={11} />{schedule.location}</small>
                      {schedule.book_title && <button type="button" className="literacy-week-book-link" onClick={() => openBookDetails(schedule.book_id)}><BookOpen size={11} />Detail buku</button>}
                      {schedule.realization_status && <small>Realisasi: {schedule.realization_status}{schedule.attendance_count == null ? '' : ` · ${schedule.attendance_count} hadir`}</small>}
                      <em className={`literacy-status ${statusForToday(schedule, today).toLocaleLowerCase('id-ID').replaceAll(' ', '-')}`}>{statusForToday(schedule, today)}</em>
                      {canManage && <div className="literacy-grid-actions">
                        <button type="button" onClick={() => openEditForm(schedule)} title="Edit jadwal" aria-label={`Edit ${schedule.activity}`}><Pencil size={13} /></button>
                        <button type="button" onClick={() => duplicateSchedule(schedule)} title="Duplikat jadwal" aria-label={`Duplikat ${schedule.activity}`}><Copy size={13} /></button>
                        <select aria-label={`Ubah status ${schedule.activity}`} value={schedule.status} onChange={(event) => changeStatus(schedule, event.target.value)}>{statusOptions.map((item) => <option key={item}>{item}</option>)}</select>
                        {canDelete && <button type="button" className="danger" onClick={() => removeSchedule(schedule)} title="Hapus jadwal" aria-label={`Hapus ${schedule.activity}`}><Trash2 size={13} /></button>}
                      </div>}
                    </article>) : <span className="literacy-grid-empty">Slot kosong</span>}
                  </div>;
                })}
              </Fragment>)}
            </div>
          </div>}
        </section>
      )}

      {form && <LiteracyScheduleForm value={form} options={options} schedules={schedules} saving={saving} error={formError} closing={formClosing} onChange={setForm} onClose={closeForm} onOpenBook={openBookDetails} onSubmit={saveSchedule} />}
      {completionTarget && <ScheduleCompletionDialog
        schedule={completionTarget}
        status={completionStatus}
        attendance={completionAttendance}
        value={completionNotes}
        saving={completionSaving}
        error={completionError}
        onStatusChange={setCompletionStatus}
        onAttendanceChange={setCompletionAttendance}
        onChange={setCompletionNotes}
        onClose={() => setCompletionTarget(null)}
        onSubmit={completeSchedule}
      />}
      {bookDetail && <LiteracyBookDetailDialog detail={bookDetail} onClose={closeBookDetails} />}
    </main>
  );
}