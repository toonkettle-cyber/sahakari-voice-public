// Turns one cloud `query` message into one `result` message.
// Only allowlisted query types are served; everything else is rejected.

import { MSG, isValidQueryType, isValidMemberId, validateMemberSummary } from '@sahakari/shared';
import { isOfficeQueryType } from '@sahakari/shared/officeProtocol';

export function handleQuery(adapter, msg) {
  const reqId = msg && typeof msg.reqId === 'string' ? msg.reqId : null;
  const fail = (error) => ({ type: MSG.RESULT, reqId, ok: false, error });

  if (!reqId) return fail('BAD_REQUEST');
  // ADR-04: office queries are answered on the office PC only, never for the cloud.
  if (isOfficeQueryType(msg.queryType)) return fail('OFFICE_QUERY_LOCAL_ONLY');
  if (!isValidQueryType(msg.queryType)) return fail('QUERY_TYPE_NOT_ALLOWED');
  if (!isValidMemberId(msg.memberId)) return fail('BAD_MEMBER_ID');

  let summary;
  try {
    summary = adapter.getSummary(msg.memberId);
  } catch (e) {
    return fail('ADAPTER_ERROR');
  }
  if (!summary) return fail('MEMBER_NOT_FOUND');
  const problems = validateMemberSummary(summary);
  if (problems.length) return fail('BAD_SUMMARY');

  return { type: MSG.RESULT, reqId, ok: true, queryType: msg.queryType, summary };
}
