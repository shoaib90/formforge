import loan from '../../../examples/loan-application.json';
import support from '../../../examples/support-ticket.json';
import signup from '../../../examples/event-signup.json';

/** Demo configs shipped with the builder. They are also integration-test fixtures. */
export const examples: Record<string, unknown> = {
  'Loan application': loan,
  'Support ticket triage': support,
  'Meetup sign-up': signup,
};
