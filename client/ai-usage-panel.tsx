import { useEffect, useState } from 'react';
import type { AiUsageReport } from '../server/ai-usage.js';
import { accountRequest } from './api.js';
import { usd } from './usd.js';

const post = (path: string, signal?: AbortSignal) =>
  accountRequest(path, { method: 'POST', signal });

async function readUsage(signal?: AbortSignal) {
  return (await (await post('/api/v1/admin/ai', signal)).json()) as AiUsageReport;
}

const LOAD_FAILED = 'Could not load AI usage. Try again.';

/** Usage of AI requests in this service, and the emergency stop */
export function AiUsagePanel() {
  const [usage, setUsage] = useState<AiUsageReport>();
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void readUsage(signal)
      .then((value) => {
        if (!signal.aborted) setUsage(value);
      })
      .catch(() => {
        if (!signal.aborted) setNotice(LOAD_FAILED);
      })
      .finally(() => {
        if (!signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, []);

  async function refresh() {
    setPending(true);
    setNotice('');
    try {
      setUsage(await readUsage());
    } catch {
      setNotice(LOAD_FAILED);
    } finally {
      setPending(false);
    }
  }

  async function stop() {
    if (
      !window.confirm(
        'Stop all new AI requests for everyone? Only the database owner can turn AI on again.',
      )
    )
      return;
    setPending(true);
    setNotice('');
    try {
      await post('/api/v1/admin/ai/stop');
      setUsage((current) => current && { ...current, enabled: false });
      setNotice('AI is stopped. Requests that were already running may still finish.');
    } catch {
      setNotice('Could not confirm that AI stopped. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section>
      <h2>AI usage</h2>
      {usage && (
        <>
          <dl className="account-details">
            <div>
              <dt>AI requests</dt>
              <dd>{usage.enabled ? 'On' : 'Off'}</dd>
            </div>
            <div>
              <dt>Cost this month</dt>
              <dd>
                {usd(usage.monthCostMicros)}
                {usage.limits && ` of ${usd(usage.limits.monthlyCostMicros)}`}
              </dd>
            </div>
            <div>
              <dt>Requests</dt>
              <dd>
                {usage.todayRequests} today, {usage.monthRequests} this month
              </dd>
            </div>
            <div>
              <dt>Running now</dt>
              <dd>{usage.running}</dd>
            </div>
            {usage.limits && (
              <div>
                <dt>Limits for each user</dt>
                <dd>
                  {usage.limits.userDailyRequests} a day, {usage.limits.userMinuteRequests} a minute
                </dd>
              </div>
            )}
          </dl>
          {usage.accounts.length > 0 && (
            <div className="ai-usage-table">
              <table>
                <caption>Users with the highest cost this month</caption>
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Today</th>
                    <th scope="col">Month</th>
                    <th scope="col">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.accounts.map((account, index) => (
                    <tr key={index}>
                      <th scope="row">{account.email}</th>
                      <td>{account.todayRequests}</td>
                      <td>{account.monthRequests}</td>
                      <td>{usd(account.monthCostMicros)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p>
            Days and months are in UTC. A request with an unknown cost counts as its highest
            possible cost.
          </p>
        </>
      )}
      <div className="actions">
        {/* The stop also works when the usage cannot be read. */}
        {usage?.enabled !== false && (
          <button type="button" disabled={pending} onClick={() => void stop()}>
            Stop AI
          </button>
        )}
        <button type="button" disabled={pending} onClick={() => void refresh()}>
          Refresh usage
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
