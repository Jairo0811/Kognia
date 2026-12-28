import { FormEvent, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, AuthSession, logoutSession, getSession, saveSession } from './lib/api';
import {
  InstructorAssessmentsPage,
  LearningCoursePage,
  MyLearningPage,
  QuizPage,
} from './block2';

type CourseSummary = {
  id: string;
  title: string;
  slug: string;
  summary: string;
  level: string;
  category: string;
  instructorUserId: string;
  sections: number;
  lessons: number;
};

type Category = { id: string; name: string; slug: string; description?: string };

type InstructorCourse = {
  id: string;
  title: string;
  slug: string;
  status: number;
  level: string;
  categoryId: string;
};

type InstructorLesson = {
  id: string;
  title: string;
  lessonType: string;
  content?: string;
  videoUrl?: string;
  position: number;
  isPreview: boolean;
};

type InstructorSection = {
  id: string;
  title: string;
  position: number;
  lessons: InstructorLesson[];
};

type InstructorCourseDetail = InstructorCourse & {
  summary: string;
  description: string;
  instructorUserId: string;
  sections: InstructorSection[];
};

function Layout({ children }: { children: React.ReactNode }) {
  const session = getSession();
  const navigate = useNavigate();
  const logout = () => {
    void logoutSession();
    navigate('/');
  };

  return (
    <>
      <header>
        <nav aria-label="Navegación principal">
          <Link to="/">Kognia</Link>{' '}
          <Link to="/courses">Cursos</Link>{' '}
          {session ? (
            <>
              <Link to="/my-learning">Mi aprendizaje</Link>{' '}
              <Link to="/certificates">Certificados</Link>{' '}
              {session.roles.some((role) => role === 'Instructor' || role === 'Administrator') && <><Link to="/instructor">Instructor</Link>{' '}</>}
              <button type="button" onClick={logout}>Cerrar sesión</button>
            </>
          ) : (
            <>
              <Link to="/login">Iniciar sesión</Link>{' '}
              <Link to="/register">Crear cuenta</Link>
            </>
          )}
        </nav>
      </header>
      {children}
    </>
  );
}

function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const session = await api<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      saveSession(session);
      navigate('/');
    } catch {
      setError('No fue posible iniciar sesión. Verifica tus credenciales y la confirmación del correo.');
    } finally { setBusy(false); }
  }

  return (
    <Layout>
      <main>
        <h1>Iniciar sesión</h1>
        <form onSubmit={submit}>
          <label>Correo electrónico<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label>Contraseña<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          <button type="submit" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        <Link to="/forgot-password">¿Olvidaste tu contraseña?</Link>{' '}<Link to="/resend-confirmation">Reenviar confirmación</Link>
      </main>
    </Layout>
  );
}

function RegisterPage() {
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    try {
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify(form) });
      setMessage('Cuenta creada. Confirma tu correo antes de iniciar sesión.');
    } catch {
      setMessage('No fue posible crear la cuenta.');
    }
  }

  return (
    <Layout>
      <main>
        <h1>Crear cuenta</h1>
        <form onSubmit={submit}>
          <label>Nombre<input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
          <label>Apellido<input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
          <label>Correo<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <label>Contraseña<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} /></label>
          <button type="submit">Registrarme</button>
        </form>
        {message && <p role="status">{message}</p>}
      </main>
    </Layout>
  );
}

function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setMessage('Si la cuenta existe, recibirás instrucciones para restablecer la contraseña.');
    } catch { setMessage('No fue posible solicitar la recuperación. Intenta nuevamente.'); }
  }

  return (
    <Layout>
      <main>
        <h1>Recuperar contraseña</h1>
        <form onSubmit={submit}>
          <label>Correo<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <button type="submit">Enviar instrucciones</button>
        </form>
        {message && <p role="status">{message}</p>}
      </main>
    </Layout>
  );
}

function AccountActionPage({ action }: { action: 'confirm-email' | 'reset-password' | 'resend-confirmation' }) {
  const [params] = useState(() => new URLSearchParams(window.location.hash.slice(1)));
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const token = params.get('token');
  const userId = params.get('userId');
  const missing = action !== 'resend-confirmation' && (!token || (action === 'confirm-email' && !userId));

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (missing || busy || done) return;
    setBusy(true); setMessage('');
    try {
      const body = action === 'confirm-email' ? { userId, token } :
        action === 'reset-password' ? { email, token, newPassword: password } : { email };
      await api(`/api/auth/${action}`, { method: 'POST', body: JSON.stringify(body) });
      setDone(true);
      setMessage(action === 'resend-confirmation' ? 'Si corresponde, recibirás un nuevo enlace.' :
        action === 'confirm-email' ? 'Correo confirmado. Ya puedes iniciar sesión.' : 'Contraseña actualizada.');
    } catch { setMessage('No fue posible completar la solicitud. Comprueba el enlace o solicita uno nuevo.'); }
    finally { setBusy(false); }
  }

  return <Layout><main>
    <h1>{action === 'confirm-email' ? 'Confirmar correo' : action === 'reset-password' ? 'Restablecer contraseña' : 'Reenviar confirmación'}</h1>
    {missing ? <p role="alert">El enlace es incompleto o inválido. Solicita uno nuevo.</p> : !done && <form onSubmit={submit}>
      {action !== 'confirm-email' && <label>Correo<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>}
      {action === 'reset-password' && <label>Nueva contraseña<input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} /></label>}
      <button type="submit" disabled={busy}>{busy ? 'Procesando…' : 'Continuar'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
    <Link to="/login">Volver a iniciar sesión</Link>
  </main></Layout>;
}

function CoursesPage() {
  const session = getSession();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api<CourseSummary[]>(`/api/catalog/courses${query ? `?q=${encodeURIComponent(query)}` : ''}`)
      .then(setCourses)
      .catch(() => setCourses([]));
  }, [query]);

  async function enroll(courseId: string) {
    if (!session) {
      navigate('/login');
      return;
    }
    try {
      await api(`/api/learning/courses/${courseId}/enroll`, { method: 'POST' });
      setMessage('Inscripción completada. Ya puedes comenzar el curso.');
      navigate(`/learn/${courseId}`);
    } catch {
      setMessage('No fue posible completar la inscripción.');
    }
  }

  return (
    <Layout>
      <main>
        <h1>Catálogo de cursos</h1>
        <label>Buscar cursos<input value={query} onChange={(e) => setQuery(e.target.value)} /></label>
        {message && <p role="status">{message}</p>}
        {courses.length === 0 ? <p>No hay cursos publicados todavía.</p> : (
          <ul>
            {courses.map((course) => (
              <li key={course.id}>
                <h2>{course.title}</h2>
                <p>{course.summary}</p>
                <p>{course.category} · {course.level} · {course.lessons} lecciones</p>
                <button type="button" onClick={() => void enroll(course.id)}>{session ? 'Inscribirme / continuar' : 'Inicia sesión para inscribirte'}</button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </Layout>
  );
}

function InstructorPage() {
  const session = getSession();
  const [courses, setCourses] = useState<InstructorCourse[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selected, setSelected] = useState<InstructorCourseDetail | null>(null);
  const [form, setForm] = useState({ title: '', slug: '', summary: '', description: '', level: 'Beginner', categoryId: '' });
  const [sectionTitle, setSectionTitle] = useState('');
  const [message, setMessage] = useState('');

  const canManage = session?.roles.some((role) => role === 'Instructor' || role === 'Administrator') ?? false;

  useEffect(() => {
    if (!canManage) return;
    Promise.all([
      api<InstructorCourse[]>('/api/instructor/courses'),
      api<Category[]>('/api/catalog/categories'),
    ]).then(([courseData, categoryData]) => {
      setCourses(courseData);
      setCategories(categoryData);
      if (categoryData[0]) {
        setForm((current) => current.categoryId ? current : { ...current, categoryId: categoryData[0].id });
      }
    }).catch(() => setMessage('No fue posible cargar el portal del instructor.'));
  }, [canManage]);

  if (!session) return <Navigate to="/login" replace />;
  if (!canManage) return <Layout><main><h1>Portal del instructor</h1><p>Tu cuenta no tiene el rol de Instructor o Administrator.</p></main></Layout>;

  async function reloadCourses() {
    setCourses(await api<InstructorCourse[]>('/api/instructor/courses'));
  }

  async function openCourse(id: string) {
    setMessage('');
    try {
      setSelected(await api<InstructorCourseDetail>(`/api/instructor/courses/${id}`));
    } catch {
      setMessage('No fue posible abrir el curso.');
    }
  }

  async function refreshSelected() {
    if (selected) setSelected(await api<InstructorCourseDetail>(`/api/instructor/courses/${selected.id}`));
  }

  async function createCourse(event: FormEvent) {
    event.preventDefault();
    setMessage('');
    try {
      await api('/api/instructor/courses', { method: 'POST', body: JSON.stringify(form) });
      setMessage('Curso creado como borrador.');
      setForm({ title: '', slug: '', summary: '', description: '', level: 'Beginner', categoryId: categories[0]?.id ?? '' });
      await reloadCourses();
    } catch {
      setMessage('No fue posible crear el curso.');
    }
  }

  async function addSection(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    await api(`/api/instructor/courses/${selected.id}/sections`, {
      method: 'POST',
      body: JSON.stringify({ title: sectionTitle, position: selected.sections.length + 1 }),
    });
    setSectionTitle('');
    setMessage('Sección agregada.');
    await refreshSelected();
  }

  async function addLesson(event: FormEvent<HTMLFormElement>, section: InstructorSection) {
    event.preventDefault();
    const lessonForm = event.currentTarget;
    const data = new FormData(lessonForm);
    await api(`/api/instructor/sections/${section.id}/lessons`, {
      method: 'POST',
      body: JSON.stringify({
        title: String(data.get('title') ?? ''),
        lessonType: String(data.get('lessonType') ?? 'Text'),
        content: String(data.get('content') ?? '') || null,
        videoUrl: String(data.get('videoUrl') ?? '') || null,
        position: section.lessons.length + 1,
        isPreview: data.get('isPreview') === 'on',
      }),
    });
    lessonForm.reset();
    setMessage('Lección agregada.');
    await refreshSelected();
  }

  async function publishCourse() {
    if (!selected) return;
    try {
      await api(`/api/instructor/courses/${selected.id}/publish`, { method: 'POST' });
      setMessage('Curso publicado correctamente.');
      await Promise.all([refreshSelected(), reloadCourses()]);
    } catch {
      setMessage('El curso necesita al menos una sección y una lección antes de publicarse.');
    }
  }

  return (
    <Layout>
      <main>
        <h1>Portal del instructor</h1>
        {message && <p role="status">{message}</p>}
        <section>
          <h2>Crear curso</h2>
          <form onSubmit={createCourse}>
            <label>Título<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></label>
            <label>Slug<input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} required /></label>
            <label>Resumen<textarea value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} required /></label>
            <label>Descripción<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required /></label>
            <label>Nivel<select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
            <label>Categoría<select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} required>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <button type="submit">Crear borrador</button>
          </form>
        </section>

        <section>
          <h2>Mis cursos</h2>
          {courses.length === 0 ? <p>No tienes cursos todavía.</p> : (
            <ul>{courses.map((course) => <li key={course.id}>{course.title} — {course.status === 1 ? 'Publicado' : 'Borrador'}{' '}
              <button type="button" onClick={() => void openCourse(course.id)}>Editar contenido</button>{' '}
              <Link to={`/instructor/courses/${course.id}/assessments`}>Evaluaciones</Link>
            </li>)}</ul>
          )}
        </section>

        {selected && (
          <section aria-labelledby="course-editor-title">
            <h2 id="course-editor-title">Editor: {selected.title}</h2>
            <p>{selected.summary}</p>
            <p>Estado: {selected.status === 1 ? 'Publicado' : 'Borrador'} · {selected.sections.length} secciones</p>
            <button type="button" onClick={() => void publishCourse()} disabled={selected.status === 1}>Publicar curso</button>

            <form onSubmit={addSection}>
              <h3>Nueva sección</h3>
              <label>Título de la sección<input value={sectionTitle} onChange={(e) => setSectionTitle(e.target.value)} required /></label>
              <button type="submit">Agregar sección</button>
            </form>

            {selected.sections.map((section) => (
              <article key={section.id}>
                <h3>{section.position}. {section.title}</h3>
                {section.lessons.length === 0 ? <p>Sin lecciones.</p> : (
                  <ol>{section.lessons.map((lesson) => <li key={lesson.id}>{lesson.title} · {lesson.lessonType}{lesson.isPreview ? ' · Vista previa' : ''}</li>)}</ol>
                )}
                <form onSubmit={(event) => void addLesson(event, section)}>
                  <h4>Agregar lección</h4>
                  <label>Título<input name="title" required /></label>
                  <label>Tipo<select name="lessonType" defaultValue="Text"><option>Text</option><option>Video</option><option>Resource</option></select></label>
                  <label>Contenido<textarea name="content" /></label>
                  <label>URL de video<input name="videoUrl" type="url" /></label>
                  <label><input name="isPreview" type="checkbox" /> Disponible como vista previa</label>
                  <button type="submit">Agregar lección</button>
                </form>
              </article>
            ))}
          </section>
        )}
      </main>
    </Layout>
  );
}

function NotFoundPage() {
  return <Layout><main><h1>404</h1><p>La página solicitada no existe.</p></main></Layout>;
}

export function App() {
  return (
    <Routes>
      <Route path="/home" element={<Navigate to="/" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/confirm-email" element={<AccountActionPage key="confirm" action="confirm-email" />} />
      <Route path="/reset-password" element={<AccountActionPage key="reset" action="reset-password" />} />
      <Route path="/resend-confirmation" element={<AccountActionPage key="resend" action="resend-confirmation" />} />
      <Route path="/courses" element={<CoursesPage />} />
      <Route path="/my-learning" element={<MyLearningPage />} />
      <Route path="/learn/:courseId" element={<LearningCoursePage />} />
      <Route path="/quiz/:quizId" element={<QuizPage />} />
      <Route path="/instructor" element={<InstructorPage />} />
      <Route path="/instructor/courses/:courseId/assessments" element={<InstructorAssessmentsPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
