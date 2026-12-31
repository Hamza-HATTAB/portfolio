import { Summary } from "@/components/workbench/form-controls"
export function SystemInspector() {
  return <details className="system-inspector">
    <Summary>Services et mesures</Summary>
    <dl>
      <div><dt>API · NestJS</dt><dd>Authentifie l’espace et sert ses preuves et ses mesures.</dd></div>
      <div><dt>PostgreSQL · SpendBucket</dt><dd>Conserve les réservations et les coûts réglés, en micro-euros.</dd></div>
      <div><dt>PostgreSQL · OutboxEvent</dt><dd>Conserve les opérations en attente d’envoi à la file.</dd></div>
      <div><dt>PostgreSQL · AuditEvent</dt><dd>Enregistre les actions et leurs versions.</dd></div>
      <div><dt>Redis · Worker</dt><dd>Le worker publie un signal lorsqu’il peut accéder à la file.</dd></div>
    </dl>
  </details>
}
