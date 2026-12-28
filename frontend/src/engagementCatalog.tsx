import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, getSession } from './lib/api';

type Course = {
  id: string;
  title: string;
  summary: string;
  level: string;
  category: string;
  lessons: number;
};

export function EngagementCatalogPage() {
  const session = getSession();
  const navigate = useNavigate();
  const [courses, setCourses] = useState<Course[]>([]);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(false);
    api<Course[]>(`/api/catalog/courses?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
      .then(setCourses)
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, attempt]);

  async function favorite(courseId: string) {
    if (!session) { navigate('/login'); return; }
    try {
      await api(`/api/engagement/favorites/${courseId}`, { method: 'POST' });
      setMessage('Curso agregado a favoritos.');
    } catch {
      setMessage('No fue posible guardar el curso.');
    }
  }

  return <main>
    <p><Link to="/">← Inicio</Link></p>
    <h1>Descubrir y guardar cursos</h1>
    <label>Buscar cursos<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
    {message && <p role="status">{message}</p>}
    {loading ? <p role="status">Cargando cursos…</p> : error ? <p role="alert">No fue posible cargar los cursos. <button type="button" onClick={() => setAttempt(value => value + 1)}>Reintentar</button></p> : courses.length === 0 ? <p>No hay cursos publicados todavía.</p> : <ul>{courses.map((course) => <li key={course.id}>
      <h2>{course.title}</h2><p>{course.summary}</p><p>{course.category} · {course.level} · {course.lessons} lecciones</p>
      <button type="button" onClick={() => void favorite(course.id)}>{session ? 'Agregar a favoritos' : 'Inicia sesión para guardar'}</button>{' '}
      <Link to={`/courses/${course.id}/reviews`}>Reseñas</Link>
    </li>)}</ul>}
  </main>;
}
