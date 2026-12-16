import { useMemo, useState, useEffect, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Play, Lock, Clock, Calendar, CalendarPlus, AlertCircle } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { buildGoogleCalendarUrl } from "@/lib/simulado-helpers";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { useSimulados } from "@/hooks/useSimulados";
import type { SimuladoWithStatus } from "@/types";
import {
  COMO_FUNCIONA_MODAL_OPEN_EVENT,
  ComoFuncionaSimuladosTrigger,
} from "@/components/simulados/ComoFuncionaTutorial";
import { PageTransition } from "@/components/premium/PageTransition";
import { useOfflineAttempt } from "@/hooks/useOfflineAttempt";
import { SimuladosTimelineSection } from "@/components/simulados/SimuladosTimelineSection";
import { OfflineModeSimpleDialog } from "@/components/simulados/OfflineModeSimpleDialog";
import { trackEvent } from "@/lib/analytics";
import { useAppConfig } from '@/hooks/useAppConfig';
import { useUserEdition } from '@/hooks/useUserEdition';
import { editionBadge } from '@/lib/edition-groups';
import { formatSimuladoLabel } from '@/lib/editions';
import { selectHomeSimulado } from '@/lib/home-hero-state';
import { EditionTargetPrompt } from '@/components/editions/EditionTargetPrompt';
import type { ExamEdition } from '@/types/edition';

// ─── Loading skeleton ────────────────────────────────────────────────────────

function LoadingSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-[220px] rounded-[24px] bg-muted/40" />
      {[1, 2, 3].map(i => (
        <div key={i} className="h-[80px] rounded-xl bg-muted/30 ml-8" />
      ))}
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function SimuladosPage() {
  const editionsUi = useAppConfig('editions_ui');
  return editionsUi ? <EditionSimuladosPage /> : <SimuladosContent />;
}

function EditionSimuladosPage() {
  const { userEdition } = useUserEdition();
  return <SimuladosContent editionsUi currentEdition={userEdition} />;
}

function SimuladosContent({ editionsUi = false, currentEdition }: { editionsUi?: boolean; currentEdition?: ExamEdition | null }) {
  const prefersReducedMotion = useReducedMotion();
  const { simulados, loading, error, refetch } = useSimulados();
  const navigate = useNavigate();
  const { activeAttempt } = useOfflineAttempt();
  const offlineAttemptExpired = !!activeAttempt && Date.parse(activeAttempt.effective_deadline) < Date.now();
  const [searchParams, setSearchParams] = useSearchParams();

  // Auto-open mode modal when navigating with ?openModal=<simuladoId>
  const openModalId = searchParams.get("openModal");
  const openModalSim = useMemo(
    () => (openModalId ? simulados.find(s => s.id === openModalId) ?? null : null),
    [openModalId, simulados],
  );
  const [autoModalOpen, setAutoModalOpen] = useState(false);

  // Modal de escolha online/offline disparado por cards da timeline.
  const [timelineModeSim, setTimelineModeSim] = useState<SimuladoWithStatus | null>(null);

  useEffect(() => {
    if (openModalSim && !loading) {
      setAutoModalOpen(true);
    }
  }, [openModalSim, loading]);

  const handleAutoModalChange = (open: boolean) => {
    setAutoModalOpen(open);
    if (!open && openModalId) {
      searchParams.delete("openModal");
      setSearchParams(searchParams, { replace: true });
    }
  };

  const listTracked = useRef(false);
  useEffect(() => {
    if (loading || listTracked.current) return;
    listTracked.current = true;
    const available = simulados.filter(s => s.status === 'available' || s.status === 'available_late').length;
    const inProgress = simulados.filter(s => s.status === 'in_progress').length;
    const completed = simulados.filter(s => s.status === 'completed').length;
    trackEvent('simulados_list_viewed', {
      total_simulados: simulados.length,
      available_count: available,
      in_progress_count: inProgress,
      completed_count: completed,
      has_active_offline: !!activeAttempt,
    });
  }, [loading, simulados, activeAttempt]);

  const heroSimulado = useMemo(() => {
    if (editionsUi) return selectHomeSimulado(simulados, currentEdition ?? null, new Date());
    const candidates = editionsUi ? simulados.filter(sim => !!currentEdition && sim.editionId === currentEdition.id) : simulados;
    const active = candidates.find(s => s.status === "available" || s.status === "in_progress");
    if (active) return active;
    const upcomingSorted = candidates
      .filter(s => s.status === "upcoming")
      .sort((a, b) => Date.parse(a.executionWindowStart) - Date.parse(b.executionWindowStart));
    return upcomingSorted[0] ?? null;
  }, [simulados, editionsUi, currentEdition]);

  const timelineItems = useMemo(() => {
    const active = simulados
      .filter(s => s.status === "available" || s.status === "in_progress")
      .sort((a, b) => Date.parse(a.executionWindowStart) - Date.parse(b.executionWindowStart));
    const finished = simulados
      .filter(s =>
        s.status === "closed_waiting" ||
        s.status === "completed" ||
        s.status === "results_available" ||
        s.status === "available_late"
      )
      .sort((a, b) => Date.parse(b.executionWindowStart) - Date.parse(a.executionWindowStart));
    const upcoming = simulados
      .filter(s => s.status === "upcoming")
      .sort((a, b) => Date.parse(a.executionWindowStart) - Date.parse(b.executionWindowStart));
    return [...active, ...finished, ...upcoming];
  }, [simulados]);

  if (loading) {
    return (
      <>
        <PageHeader title="Simulados" badge={currentEdition?.label || 'ENAMED'} />
        <LoadingSkeleton />
      </>
    );
  }

  if (error) {
    return (
      <>
        <PageHeader title="Simulados" badge={currentEdition?.label || 'ENAMED'} />
        <EmptyState
          variant="error"
          title="Não foi possível carregar os simulados"
          description={error}
          onRetry={() => refetch()}
          backHref="/"
          backLabel="Voltar ao início"
        />
      </>
    );
  }

  return (
    <PageTransition>
      <PageHeader
        title="Simulados"
        subtitle={editionsUi ? 'Simulados de preparação elaborados pelos professores do SanarFlix PRO.' : '100 questões inéditas no modelo ENAMED, elaboradas pelos professores do SanarFlix PRO.'}
        subtitlePlacement="inline-end"
        badge={currentEdition?.label || editionBadge(heroSimulado)}
      />

      <EditionTargetPrompt />

      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.4, delay: prefersReducedMotion ? 0 : 0.05 }}
        className="mb-6"
      >
        <ComoFuncionaSimuladosTrigger />
      </motion.div>

      {/* Offline attempt reminder banner */}
      {activeAttempt && (
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm"
          style={{
            background: "hsl(345, 65%, 10%)",
            borderColor: "hsl(345, 65%, 30%)",
            color: "hsl(345, 65%, 90%)",
          }}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#e83862]" />
            <span>
              {offlineAttemptExpired
                ? "Você tem um gabarito de prova offline pendente. Preencha o gabarito digital para registrar seu resultado."
                : "Você tem uma prova offline em andamento. Preencha o gabarito digital para registrar seu resultado."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate(`/simulados/${activeAttempt.simulado_slug}/gabarito`)}
            className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-80"
            style={{ background: "hsl(345, 65%, 30%)", color: "#fff" }}
          >
            Preencher agora
          </button>
        </motion.div>
      )}

      {editionsUi && !simulados.some(sim => sim.editionId === currentEdition?.id) && (
        <EmptyState title="Calendário em breve" description="Enquanto isso, pratique com simulados de edições anteriores."
          backHref="/simulados?filter=treino" backLabel="Ver treinos" />
      )}

      {heroSimulado ? (
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.5 }}
          className="mb-8"
        >
          <HeroCard
            sim={heroSimulado}
            hasActiveAttempt={
              (!!activeAttempt && !offlineAttemptExpired) ||
              (!!heroSimulado.userState?.started && !heroSimulado.userState?.finished)
            }
          />
        </motion.div>
      ) : (
        !editionsUi && simulados.length === 0 && (
          <EmptyState
            title="Nenhum simulado disponível no momento"
            description="Fique de olho, em breve novos simulados serão publicados!"
            backHref="/"
            backLabel="Voltar ao início"
          />
        )
      )}

      {(timelineItems.length > 0 || editionsUi) && (
        <SimuladosTimelineSection
          items={timelineItems}
          editionsUi={editionsUi}
          currentEditionId={currentEdition?.id}
          reduced={!!prefersReducedMotion}
          onStartSimulado={(sim) => setTimelineModeSim(sim)}
        />
      )}

      {timelineModeSim && (
        <OfflineModeSimpleDialog
          open={!!timelineModeSim}
          onOpenChange={(open) => { if (!open) setTimelineModeSim(null); }}
          sim={timelineModeSim}
        />
      )}

      {/* Auto-open modal from ?openModal= query param (e.g. from Home hero CTA) */}
      {openModalSim && (
        <OfflineModeSimpleDialog
          open={autoModalOpen}
          onOpenChange={handleAutoModalChange}
          sim={openModalSim}
        />
      )}
    </PageTransition>
  );
}

// ─── Sub-component stubs (replaced in subsequent tasks) ──────────────────────

function formatDeadlineTicker(windowEnd: string): string {
  const end = parseISO(windowEnd);
  const diff = end.getTime() - Date.now();
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  if (days > 0) return `Janela fecha em ${days} dia${days > 1 ? "s" : ""} e ${hours}h`;
  if (hours > 0) {
    const mins = Math.floor((diff % 3_600_000) / 60_000);
    return `Janela fecha em ${hours}h${mins ? ` e ${mins}min` : ""}`;
  }
  return `Janela fecha em breve`;
}

function HeroCard({
  sim,
  hasActiveAttempt,
}: {
  sim: SimuladoWithStatus;
  hasActiveAttempt: boolean;
}) {
  if (sim.status === "available" || sim.status === "in_progress") {
    return <HeroCardActive sim={sim} hasActiveAttempt={hasActiveAttempt} />;
  }
  if (sim.status === "upcoming") {
    return <HeroCardUpcoming sim={sim} />;
  }
  return null;
}

function HeroCardActive({ sim, hasActiveAttempt }: { sim: SimuladoWithStatus; hasActiveAttempt: boolean }) {
  const isInProgress = sim.status === "in_progress";
  const alreadyStarted = isInProgress;
  const isOfflineAttempt = sim.userState?.attemptType === "offline";
  const ctaLabel = alreadyStarted
    ? isOfflineAttempt
      ? "Enviar gabarito"
      : "Continuar Simulado"
    : "Iniciar Simulado";
  const isBlocked = hasActiveAttempt && !alreadyStarted;
  const [showModeModal, setShowModeModal] = useState(false);

  return (
    <div
      className="relative w-full rounded-[24px] overflow-hidden p-5 md:p-6"
      style={{
        background: "linear-gradient(142deg, #5a1530 0%, #2e0c1e 55%, #160610 100%)",
        border: "1px solid rgba(232,56,98,.28)",
      }}
    >
      {/* White top thread */}
      <div
        className="absolute inset-x-0 top-0 h-px"
        style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,.12) 40%, transparent)" }}
      />
      {/* Glow 1 */}
      <div
        className="pointer-events-none absolute -top-12 -left-12 w-64 h-64 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(232,56,98,.2) 0%, transparent 70%)" }}
      />
      {/* Glow 2 */}
      <div
        className="pointer-events-none absolute -bottom-16 -right-8 w-72 h-72 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(142,31,61,.18) 0%, transparent 65%)" }}
      />
      {/* Lateral overlay */}
      <div
        className="pointer-events-none absolute inset-y-0 right-0 w-1/2"
        style={{ background: "radial-gradient(ellipse at right, rgba(90,21,48,.4) 0%, transparent 70%)" }}
      />

      <div className="relative z-10">
        {/* Top row */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span
              className="sim-dot-pulse w-2 h-2 rounded-full"
              style={{ background: "#e83862" }}
            />
            <span className="text-xs font-semibold uppercase tracking-wider text-white/80">
              {isInProgress && sim.userState?.isWithinWindow === false ? 'Treino · Em andamento' : isInProgress ? "Em andamento" : "Janela aberta"}
            </span>
          </div>
          <span
            className="text-xs font-bold px-2.5 py-1 rounded-lg"
            style={{
              background: "rgba(255,255,255,.08)",
              border: "1px solid rgba(255,255,255,.12)",
              color: "rgba(255,255,255,.7)",
            }}
          >
            {formatSimuladoLabel(sim)}
          </span>
        </div>

        {/* Title */}
        <h2
          className="font-bold text-white mb-3"
          style={{ fontSize: "clamp(18px, 3.5vw, 22px)" }}
        >
          {sim.title}
        </h2>

        {/* Meta row */}
        <div className="flex flex-wrap items-center gap-3 mb-5 text-white/60 text-xs">
          <span className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            {format(parseISO(sim.executionWindowStart), "dd/MM", { locale: ptBR })}
            {" – "}
            {format(parseISO(sim.executionWindowEnd), "dd/MM", { locale: ptBR })}
          </span>
          <span>{sim.questionsCount} questões</span>
        </div>

        {/* Deadline ticker */}
        <div
          className="flex items-center gap-2 rounded-lg px-3 py-2 mb-5 text-xs font-medium"
          style={{
            background: "rgba(232,56,98,.1)",
            border: "1px solid rgba(232,56,98,.18)",
            color: "rgba(255,255,255,.75)",
          }}
        >
          <Clock className="w-3.5 h-3.5 shrink-0 text-[#e83862]" />
          {sim.userState?.isWithinWindow === false
            ? 'Treino: esta realização não entra no ranking nacional.'
            : `${formatDeadlineTicker(sim.executionWindowEnd)} — realize agora para entrar no ranking`}
        </div>

        {/* CTAs */}
         <div className="flex flex-wrap gap-2">
          {alreadyStarted ? (
            <Link
              to={`/simulados/${sim.slug}/${isOfflineAttempt ? "gabarito" : "prova"}`}
              className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
              style={{ background: "#e83862", color: "#fff" }}
            >
              <Play className="w-4 h-4" />
              {ctaLabel}
            </Link>
          ) : (
            <button
              type="button"
              disabled={isBlocked}
              onClick={() => setShowModeModal(true)}
              className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: "#e83862", color: "#fff" }}
            >
              {isBlocked ? <Lock className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {isBlocked ? "Prova em andamento" : ctaLabel}
            </button>
          )}
          <button
            type="button"
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-80"
            style={{
              background: "rgba(255,255,255,.08)",
              border: "1px solid rgba(255,255,255,.12)",
              color: "rgba(255,255,255,.75)",
            }}
            onClick={() => window.dispatchEvent(new CustomEvent(COMO_FUNCIONA_MODAL_OPEN_EVENT))}
          >
            Como funciona
          </button>
        </div>
      </div>

      <OfflineModeSimpleDialog open={showModeModal} onOpenChange={setShowModeModal} sim={sim} />
    </div>
  );
}

function useCountdown(targetISO: string) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(id);
  }, []);
  const target = parseISO(targetISO);
  const diff = Math.max(0, target.getTime() - now.getTime());
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  const mins = Math.floor((diff % 3_600_000) / 60_000);
  const secs = Math.floor((diff % 60_000) / 1_000);
  return { days, hours, mins, secs };
}

function CountdownBlock({ label, value }: { label: string; value: string }) {
  return (
    <div
      className="flex flex-col items-center min-w-[52px] rounded-lg px-3 py-2"
      style={{
        background: "rgba(255,255,255,.06)",
        border: "1px solid rgba(255,255,255,.08)",
      }}
    >
      <span className="text-xl font-bold text-white tabular-nums leading-none">{value}</span>
      <span className="text-[10px] font-medium uppercase tracking-wider text-white/40 mt-1">{label}</span>
    </div>
  );
}

function HeroCardUpcoming({ sim }: { sim: SimuladoWithStatus }) {
  const { days, hours, mins, secs } = useCountdown(sim.executionWindowStart);

  return (
    <div
      className="relative w-full rounded-[24px] overflow-hidden p-5 md:p-6"
      style={{
        background: "linear-gradient(142deg, #3d0d22 0%, #220810 55%, #120408 100%)",
        border: "1px solid rgba(142,31,61,.3)",
      }}
    >
      {/* White top thread */}
      <div
        className="absolute inset-x-0 top-0 h-px"
        style={{ background: "linear-gradient(90deg, transparent, rgba(255,255,255,.08) 40%, transparent)" }}
      />
      {/* Glow subdued */}
      <div
        className="pointer-events-none absolute -top-12 -left-12 w-64 h-64 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(142,31,61,.15) 0%, transparent 70%)" }}
      />

      <div className="relative z-10">
        {/* Status badge + sequence */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-full border-2"
              style={{ borderColor: "rgba(220,140,170,.6)", background: "transparent" }}
            />
            <span className="text-xs font-semibold uppercase tracking-wider text-white/50">
              Em breve
            </span>
          </div>
          <span
            className="text-xs font-bold px-2.5 py-1 rounded-lg"
            style={{
              background: "rgba(255,255,255,.05)",
              border: "1px solid rgba(255,255,255,.08)",
              color: "rgba(255,255,255,.4)",
            }}
          >
            {formatSimuladoLabel(sim)}
          </span>
        </div>

        {/* Title */}
        <h2
          className="font-bold mb-3"
          style={{ color: "rgba(255,255,255,.65)", fontSize: "clamp(18px, 3.5vw, 22px)" }}
        >
          {sim.title}
        </h2>

        {/* Meta row */}
        <div className="flex items-center gap-3 mb-5 text-white/40 text-xs">
          <span className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            Abre em {format(parseISO(sim.executionWindowStart), "dd/MM", { locale: ptBR })}
          </span>
        </div>

        {/* Countdown blocks */}
        <div className="flex items-center gap-2 mb-5 flex-wrap">
          <CountdownBlock label="dias" value={String(days).padStart(2, "0")} />
          <CountdownBlock label="horas" value={String(hours).padStart(2, "0")} />
          <CountdownBlock label="min" value={String(mins).padStart(2, "0")} />
          <CountdownBlock label="seg" value={String(secs).padStart(2, "0")} />
        </div>

        {/* CTAs */}
        <div className="flex flex-wrap gap-2 items-center">
          <button
            disabled
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-not-allowed"
            style={{
              background: "rgba(255,255,255,.08)",
              border: "1px solid rgba(255,255,255,.15)",
              color: "rgba(255,255,255,.65)",
            }}
          >
            <Lock className="w-4 h-4" />
            Ainda não disponível
          </button>
          <a
            href={buildGoogleCalendarUrl(sim)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-opacity hover:opacity-80"
            style={{
              background: "rgba(255,255,255,.08)",
              border: "1px solid rgba(255,255,255,.12)",
              color: "rgba(255,255,255,.75)",
            }}
          >
            <CalendarPlus className="w-4 h-4" />
            Adicionar ao Google Agenda
          </a>
        </div>

        {/* Info row */}
        <div className="mt-3 flex items-center gap-1.5 text-xs text-white/35">
          <Clock className="w-3 h-3" />
          Liberado automaticamente em{" "}
          {format(parseISO(sim.executionWindowStart), "dd/MM 'às' HH:mm", { locale: ptBR })}
        </div>
      </div>
    </div>
  );
}
