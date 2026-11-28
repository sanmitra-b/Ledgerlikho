-- Company records outlive individual sign-ins.
ALTER TABLE company_memberships
  DROP CONSTRAINT company_memberships_invited_by_user_id_fkey,
  ADD FOREIGN KEY (invited_by_user_id) REFERENCES business_users(id) ON DELETE SET NULL;

ALTER TABLE company_invitations
  DROP CONSTRAINT company_invitations_invited_by_user_id_fkey,
  ADD FOREIGN KEY (invited_by_user_id) REFERENCES business_users(id) ON DELETE SET NULL;

ALTER TABLE business_invoices
  ALTER COLUMN uploaded_by_user_id DROP NOT NULL,
  DROP CONSTRAINT business_invoices_uploaded_by_user_id_fkey,
  ADD FOREIGN KEY (uploaded_by_user_id) REFERENCES business_users(id) ON DELETE SET NULL;

ALTER TABLE business_approval_decisions
  ALTER COLUMN decided_by_user_id DROP NOT NULL,
  DROP CONSTRAINT business_approval_decisions_decided_by_user_id_fkey,
  ADD FOREIGN KEY (decided_by_user_id) REFERENCES business_users(id) ON DELETE SET NULL;
