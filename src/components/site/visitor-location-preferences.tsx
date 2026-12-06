"use client";

import { useEffect, useState, type FormEvent } from "react";

type Preference = { city: string; state: string; analytics: boolean; cartAlert: boolean };

function readPreference(value: unknown): Preference | null {
  if (value === null) return null;
  if (!value || typeof value !== "object") throw new Error("invalid preference");
  const item = value as Record<string, unknown>;
  if (typeof item.city !== "string" || typeof item.state !== "string" || typeof item.analytics !== "boolean" || typeof item.cartAlert !== "boolean") throw new Error("invalid preference");
  return { city: item.city, state: item.state, analytics: item.analytics, cartAlert: item.cartAlert };
}

export function VisitorLocationPreferences() {
  const [preference, setPreference] = useState<Preference | null>(null);
  const [preferenceKnown, setPreferenceKnown] = useState(false);
  const [postalCode, setPostalCode] = useState("");
  const [analytics, setAnalytics] = useState(false);
  const [cartAlert, setCartAlert] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    let disposed = false;
    async function load() {
      try {
        const response = await fetch("/api/visitas/localizacao", { cache: "no-store", credentials: "same-origin", signal: controller.signal });
        if (!response.ok) throw new Error("unavailable");
        const result = readPreference((await response.json()).data);
        if (!disposed) {
          setPreference(result);
          setPreferenceKnown(true);
          setAnalytics(result?.analytics ?? false);
          setCartAlert(result?.cartAlert ?? false);
        }
      } catch {
        if (!disposed) setError("Não foi possível consultar sua preferência. Você pode tentar salvar novamente ou remover a autorização.");
      } finally {
        clearTimeout(timeout);
        if (!disposed) setLoading(false);
      }
    }
    void load();
    return () => { disposed = true; clearTimeout(timeout); controller.abort(); };
  }, []);

  async function save(remove = false) {
    if (saving || loading) return;
    setError("");
    setMessage("");
    const deleting = remove || (!analytics && !cartAlert);
    const normalizedPostalCode = postalCode.replace(/\D/g, "");
    const keepCurrentCity = preference !== null && postalCode.trim() === "";
    if (!deleting && !keepCurrentCity && normalizedPostalCode.length !== 8) {
      setError("Informe um CEP com 8 dígitos para consultar e confirmar sua cidade.");
      return;
    }
    setSaving(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch("/api/visitas/localizacao", {
        method: deleting ? "DELETE" : "POST",
        credentials: "same-origin",
        signal: controller.signal,
        ...(deleting ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(!keepCurrentCity ? { postalCode: normalizedPostalCode } : {}), analytics, cartAlert }) }),
      });
      if (response.status === 409) {
        setError("Sua preferência mudou durante esta operação. Recarregue esta página para consultar o estado atual e escolha novamente.");
        return;
      }
      if (!response.ok) throw new Error("unavailable");
      const result = deleting ? null : readPreference((await response.json()).data);
      setPreference(result);
      setPreferenceKnown(true);
      setAnalytics(result?.analytics ?? false);
      setCartAlert(result?.cartAlert ?? false);
      setPostalCode("");
      setMessage(deleting ? "Autorização removida. A loja continua funcionando normalmente." : "Preferência salva. Seu CEP não foi guardado nesta preferência.");
    } catch {
      setError(deleting ? "Não foi possível remover a autorização. Tente novamente." : "Não foi possível salvar. Confira o CEP e tente novamente.");
    } finally {
      clearTimeout(timeout);
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save();
  }

  return (
    <section aria-labelledby="visitor-location-title" className="scroll-mt-36 rounded-xl border border-line bg-white p-5 sm:p-6" id="preferencias-de-cidade">
      <h2 className="text-lg font-black text-ink" id="visitor-location-title">Compartilhar minha cidade (opcional)</h2>
      <p className="mt-2 text-sm leading-6 text-muted" id="visitor-location-help">Você escolhe se deseja informar sua cidade/UF. Usamos o CEP somente para encontrar a cidade, por ViaCEP ou BrasilAPI; ele não é guardado nesta preferência. Não usamos GPS nem localização por IP. Você pode comprar e navegar sem autorizar.</p>
      <p className="mt-2 text-sm leading-6 text-muted">Cada uso exige sua escolha abaixo. Um cookie protegido guarda a preferência neste navegador por até 30 dias. Você pode removê-la aqui a qualquer momento.</p>
      <form aria-busy={loading || saving} className="mt-4 space-y-4" onSubmit={submit}>
        <fieldset className="space-y-4" disabled={loading || saving}>
          <legend className="sr-only">Autorizações opcionais para cidade e estado</legend>
          <div>
            <label className="block text-sm font-bold text-ink" htmlFor="visitor-location-postal-code">CEP para consultar a cidade</label>
            <input aria-describedby="visitor-location-help visitor-location-current" autoComplete="off" className="mt-2 w-full max-w-xs rounded-md border border-line px-3 py-3 text-ink focus-visible:outline-2 focus-visible:outline-brand" id="visitor-location-postal-code" inputMode="numeric" maxLength={9} onChange={event => setPostalCode(event.target.value.replace(/[^0-9-]/g, ""))} placeholder="00000-000" type="text" value={postalCode} />
            <p className="mt-2 text-xs text-muted" id="visitor-location-current">{loading ? "Consultando preferência…" : !preferenceKnown ? "Sua preferência atual não pôde ser confirmada." : preference ? `Cidade autorizada: ${preference.city}/${preference.state}. Deixe o CEP vazio para manter esta cidade e alterar somente as autorizações.` : "Nenhuma cidade autorizada neste navegador."}</p>
          </div>
          <label className="flex items-start gap-3 text-sm leading-6 text-ink"><input checked={analytics} className="mt-1 h-5 w-5 shrink-0 accent-brand" onChange={event => setAnalytics(event.target.checked)} type="checkbox" /><span>Autorizo contar minha cidade/UF no resumo agregado de visitantes do painel da loja, por até 30 dias.</span></label>
          <label className="flex items-start gap-3 text-sm leading-6 text-ink"><input checked={cartAlert} className="mt-1 h-5 w-5 shrink-0 accent-brand" onChange={event => setCartAlert(event.target.checked)} type="checkbox" /><span>Autorizo mostrar minha cidade/UF no aviso de carrinho enviado à Miauby da loja, somente em carrinhos sem medicamentos ou produtos de saúde. Esse aviso não é uma mensagem para mim.</span></label>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <button className="min-h-11 rounded-md bg-brand px-5 py-3 text-sm font-bold text-white disabled:opacity-50" disabled={loading || saving} type="submit">{saving ? "Salvando…" : "Salvar preferência"}</button>
          <button className="min-h-11 rounded-md border border-line px-5 py-3 text-sm font-bold text-ink disabled:opacity-50" disabled={loading || saving} onClick={() => { void save(true); }} type="button">Remover autorização</button>
        </div>
        <p aria-live="polite" className="text-sm text-ink" role="status">{message}</p>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </form>
    </section>
  );
}
