import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SimuladosPage from './SimuladosPage';
import type { ActiveOfflineAttempt } from '@/services/offlineApi';
import type { SimuladoWithStatus } from '@/types';
import type { PropsWithChildren } from 'react';

const data = vi.hoisted(() => ({ flag: true, edition: { id: 'e-new', label: 'ENAMED 2027.1' } as { id: string; label: string } | null,
  sims: [] as SimuladoWithStatus[], editionHook: vi.fn(), activeAttempt: null as ActiveOfflineAttempt | null }));
vi.mock('@/hooks/useAppConfig', () => ({ useAppConfig: () => data.flag }));
vi.mock('@/hooks/useUserEdition', () => ({ useUserEdition: () => { data.editionHook(); return { userEdition: data.edition }; } }));
vi.mock('@/hooks/useSimulados', () => ({ useSimulados: () => ({ simulados: data.sims, loading: false, editionsUi: data.flag }) }));
vi.mock('@/hooks/useOfflineAttempt', () => ({ useOfflineAttempt: () => ({ activeAttempt: data.activeAttempt }) }));
vi.mock('@/components/editions/EditionTargetPrompt', () => ({ EditionTargetPrompt: () => <section aria-label="Prompt de edição" /> }));
vi.mock('@/components/simulados/ComoFuncionaTutorial', () => ({ COMO_FUNCIONA_MODAL_OPEN_EVENT: 'tutorial', ComoFuncionaSimuladosTrigger: () => null }));
vi.mock('@/contexts/UserContext', () => ({ useUser: () => ({ isOnboardingComplete: true }) }));
vi.mock('@/lib/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('@/components/simulados/OfflineModeSimpleDialog', () => ({ OfflineModeSimpleDialog: () => null }));
vi.mock('framer-motion', () => ({ useReducedMotion: () => true, motion: new Proxy({}, {
  get: () => ({ children }: PropsWithChildren) => <div>{children}</div>,
}) }));

const current: SimuladoWithStatus = { id: 'new', slug: 'new', title: 'Atual', description: '', sequenceNumber: 1, editionId: 'e-new', editionCode: '2027.1',
  status: 'available', questionsCount: 80, estimatedDuration: '4h', estimatedDurationMinutes: 240,
  executionWindowStart: '2027-01-01T12:00:00Z', executionWindowEnd: '2027-01-02T12:00:00Z', resultsReleaseAt: '2027-01-03T12:00:00Z',
  themeTags: [] };
function open() { return render(<MemoryRouter><SimuladosPage /></MemoryRouter>); }

describe('SimuladosPage edition isolation', () => {
  it('keeps historical exams while the current edition calendar is empty', () => {
    data.flag = true; data.edition = { id: 'e-new', label: 'ENAMED 2027.1' };
    data.sims = [{ ...current, editionId: 'old', title: 'Antiga', status: 'completed' }];
    const { container } = open();
    expect(screen.getByText('Calendário em breve')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver treinos' })).toHaveAttribute('href', '/simulados?filter=treino');
    expect(container.querySelector('details')).toBeInTheDocument();
  });
  it('uses only the student edition for the hero and collapses older editions', () => {
    data.flag = true; data.edition = { id: 'e-new', label: 'ENAMED 2027.1' };
    data.sims = [{ ...current, id: 'old', slug: 'old', title: 'Histórica', editionId: 'e-old', editionCode: '2026' }, current];
    const { container } = open();
    expect(screen.getByRole('heading', { name: 'Atual' })).toBeInTheDocument();
    expect(screen.getAllByText('2027.1 · Simulado 1')).toHaveLength(2);
    expect(container.querySelector('details')).not.toHaveAttribute('open');
    expect(container.querySelector('summary')).toHaveTextContent('ENAMED 2026 · Treino');
    expect(screen.getAllByRole('region', { name: 'Prompt de edição' })).toHaveLength(1);
  });
  it('highlights the earliest closing open window, not input order', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2027-01-01T15:00:00Z'));
    data.flag = true; data.edition = { id: 'e-new', label: 'ENAMED 2027.1' };
    data.sims = [{ ...current, id: 'later', title: 'Fecha depois', executionWindowEnd: '2027-01-03T12:00:00Z' }, current];
    open();
    expect(screen.getByRole('heading', { name: 'Atual' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Fecha depois' })).not.toBeInTheDocument();
    vi.useRealTimers();
  });
  it('shows a neutral empty main state and keeps history when no edition resolves', () => {
    data.flag = true; data.edition = null; data.sims = [current];
    const { container } = open();
    expect(screen.queryByRole('heading', { name: 'Atual' })).not.toBeInTheDocument();
    expect(screen.getByText(/Nenhum simulado disponível nesta edição/)).toBeInTheDocument();
    expect(container.querySelector('summary')).toHaveTextContent('ENAMED 2027.1 · Treino');
    expect(screen.getByText('ENAMED')).toBeInTheDocument();
  });
  it('does not resolve editions or add disclosure controls when the flag is off', () => {
    data.flag = false; data.editionHook.mockClear(); data.sims = [{ ...current, status: 'available_late' }];
    const { container } = open();
    expect(data.editionHook).not.toHaveBeenCalled();
    expect(container.querySelector('details')).toBeNull();
    expect(screen.getByText('Histórico e próximos')).toBeInTheDocument();
  });
});

describe('SimuladosPage offline attempt deadline', () => {
  const pending: ActiveOfflineAttempt = {
    id: 'offline-attempt', simulado_id: 'other', simulado_slug: 'other', status: 'offline_pending',
    started_at: '2027-01-01T12:00:00Z', effective_deadline: '2027-01-01T16:00:00Z',
  };
  const expired = { ...pending, effective_deadline: '2027-01-01T14:00:00Z' };
  const pendingReminder = 'Você tem uma prova offline em andamento. Preencha o gabarito digital para registrar seu resultado.';
  const expiredReminder = 'Você tem um gabarito de prova offline pendente. Preencha o gabarito digital para registrar seu resultado.';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T15:00:00Z'));
    data.flag = true;
    data.edition = { id: 'e-new', label: 'ENAMED 2027.1' };
    data.sims = [current];
  });

  afterEach(() => {
    data.activeAttempt = null;
    vi.useRealTimers();
  });

  it('allows starting the featured exam when another offline attempt has expired', () => {
    data.activeAttempt = expired;
    open();
    expect(screen.getByRole('button', { name: 'Iniciar Simulado' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Prova em andamento' })).not.toBeInTheDocument();
  });

  it('blocks starting the featured exam while another offline attempt is within its deadline', () => {
    data.activeAttempt = pending;
    open();
    expect(screen.getByRole('button', { name: 'Prova em andamento' })).toBeDisabled();
  });

  it('shows the pending answer sheet reminder and action for an expired attempt', () => {
    data.activeAttempt = expired;
    open();
    expect(screen.getByText(expiredReminder)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preencher agora' })).toBeEnabled();
  });

  it('keeps the in-progress reminder while the offline attempt is within its deadline', () => {
    data.activeAttempt = pending;
    open();
    expect(screen.getByText(pendingReminder)).toBeInTheDocument();
  });

  it('allows starting the featured exam without an offline reminder when no attempt is pending', () => {
    open();
    expect(screen.getByRole('button', { name: 'Iniciar Simulado' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Preencher agora' })).not.toBeInTheDocument();
  });
});
