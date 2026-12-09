import { Router } from 'express';
import Database from 'better-sqlite3';
import { generateMagicToken } from '../magic-link.js';
import { emailField, fields, provisionCompany, ProvisioningError, textField } from '../customer-provisioning.js';
import { sendCustomerActivationEmail } from '../email-service.js';
import { upsertAndLinkVendor, dispatchVendorOnboardingEmails } from '../vendor-onboarding.js';

export function createAdminCompaniesRouter(db: Database.Database): Router {
  const router = Router();
  const canIssueCompanyInvite = (id:string) => !db.prepare(`SELECT 1 FROM organizations o JOIN platform_users u
    ON u.organization_id=o.id AND lower(u.email)=lower(o.email) WHERE o.id=? AND u.role='customer'
    AND u.status IN ('pending_registration','deactivated')`).get(id);

  const buildCustomerSetupUrl = (token: string) => {
    const baseUrl = (process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
    return `${baseUrl}/customer/setup-password?token=${token}`;
  };

  // List all corporate client companies with account activation status
  router.get('/companies', (_req, res) => {
    const companies = db
      .prepare(`
        SELECT o.id,o.name,o.gstin,o.email,o.phone,o.created_at,
          (SELECT COUNT(*) FROM platform_users u WHERE u.organization_id=o.id AND u.role='customer') AS employee_count,
          NOT EXISTS (SELECT 1 FROM platform_users u WHERE u.organization_id=o.id AND lower(u.email)=lower(o.email)
            AND u.role='customer' AND u.status IN ('pending_registration','deactivated')) AS can_issue_company_invite,
          CASE WHEN EXISTS (
            SELECT 1 FROM platform_users u
            WHERE u.organization_id = o.id
              AND u.role = 'customer'
              AND u.password_hash != ''
              AND u.status = 'active'
          ) THEN 'active' WHEN EXISTS (SELECT 1 FROM platform_users u WHERE u.organization_id=o.id AND u.role='customer')
          AND NOT EXISTS (SELECT 1 FROM platform_users u WHERE u.organization_id=o.id AND u.role='customer' AND u.status<>'deactivated')
          THEN 'deactivated' ELSE 'pending_activation' END AS account_status
        FROM organizations o
        ORDER BY o.name ASC
      `)
      .all();
    res.json(companies);
  });

  // Create a new corporate client company & dispatch self-activation email
  router.post('/companies', async (req, res) => {
    try {
      const input = fields(req.body, ['name','gstin','email','phone','shortCode']);
      const profile = {
        name: textField(input.name,'company name',160), email: emailField(input.email),
        gstin: textField(input.gstin,'GSTIN',15,false).toUpperCase(),
        phone: textField(input.phone,'phone number',40,false),
        shortCode: textField(input.shortCode,'short code',16,false),
      };
      const company = db.transaction(()=>provisionCompany(db,profile)).immediate();
      const setupUrl = buildCustomerSetupUrl(company.setup_token);
      const emailResult = await sendCustomerActivationEmail(company.email,company.name,company.name,setupUrl,false)
        .catch(()=>({success:false,error:'Unable to send activation email.'}));
      res.json({success:true,company,setupUrl,emailSent:emailResult.success,emailError:emailResult.error||null});
    } catch (err) {
      if (err instanceof ProvisioningError) return res.status(err.status).json({error:err.message});
      return res.status(500).json({error:'Unable to create the corporate company.'});
    }
  });

  // Admin copy action must rotate an expired token WITHOUT silently emailing
  // the buyer. The existing Resend Invite action remains separate and unchanged.
  router.post('/companies/:id/activation-link', (req, res) => {
    try {
      const company = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id) as any;
      if (!company) return res.status(404).json({error:'Corporate client organization not found.'});
      if (!canIssueCompanyInvite(company.id)) return res.status(409).json({error:'Manage this account through its registration or employee record.'});
      const activated = db.prepare(`SELECT id FROM platform_users
        WHERE organization_id = ? AND role = 'customer' AND password_hash != '' AND status = 'active' LIMIT 1`)
        .get(company.id);
      if (activated) return res.status(409).json({error:'The corporate buyer account is already activated. No setup link is needed.'});
      let token = company.setup_token as string | null;
      let expiry = company.setup_token_expires_at as string | null;
      if (!token || !expiry || Date.parse(expiry) <= Date.now()) {
        token = `ctok_${generateMagicToken()}`;
        expiry = new Date(Date.now() + 14*86400000).toISOString();
        db.prepare('UPDATE organizations SET setup_token = ?, setup_token_expires_at = ? WHERE id = ?')
          .run(token, expiry, company.id);
      }
      return res.json({success:true, setupUrl:buildCustomerSetupUrl(token), setup_token_expires_at:expiry});
    } catch (err:any) {
      return res.status(500).json({error:err.message || 'Unable to retrieve activation link.'});
    }
  });

  // Resend / generate activation invite link for a corporate buyer company
  router.post('/companies/:id/resend-invite', async (req, res) => {
    try {
      const company = db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.id) as any;
      if (!company) {
        return res.status(404).json({ error: 'Corporate client organization not found.' });
      }
      if (!canIssueCompanyInvite(company.id)) return res.status(409).json({error:'Manage this account through its registration or employee record.'});

      const activeUser = db
        .prepare(
          "SELECT id FROM platform_users WHERE organization_id = ? AND role = 'customer' AND password_hash != '' AND status = 'active'"
        )
        .get(company.id) as any;
      if (activeUser && !req.body?.force) {
        return res.status(400).json({ error: 'This corporate buyer account is already activated.' });
      }

      let setupToken = company.setup_token as string | null;
      let setupExpiresAt = company.setup_token_expires_at as string | null;
      const isExpired = setupExpiresAt ? new Date() > new Date(setupExpiresAt) : true;

      if (!setupToken || isExpired || req.body?.rotate) {
        setupToken = `ctok_${generateMagicToken()}`;
        setupExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
        db.prepare('UPDATE organizations SET setup_token = ?, setup_token_expires_at = ? WHERE id = ?').run(
          setupToken,
          setupExpiresAt,
          company.id
        );
      }

      const setupUrl = buildCustomerSetupUrl(setupToken);
      const emailResult = await sendCustomerActivationEmail(
        company.email,
        company.name,
        company.name,
        setupUrl,
        false
      );

      res.json({
        success: true,
        setup_token: setupToken,
        setup_token_expires_at: setupExpiresAt,
        setupUrl,
        emailSent: emailResult.success,
        emailError: emailResult.error || null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to resend activation email.' });
    }
  });

  // Get a specific company's vendor pool
  router.get('/companies/:id/vendors', (req, res) => {
    const vendors = db.prepare(`
      SELECT v.* 
      FROM vendors v
      JOIN company_vendors cv ON v.id = cv.vendor_id
      WHERE cv.company_id = ?
      ORDER BY v.company_name ASC
    `).all(req.params.id);
    res.json((vendors as any[]).map(({password_hash, onboarding_token, token_history, ...safe}) => safe));
  });

  // Add/associate a vendor into a company's specific vendor pool (unified onboarding pipeline)
  router.post('/companies/:id/vendors', async (req, res) => {
    const companyId = req.params.id;
    const company = db.prepare('SELECT id FROM organizations WHERE id = ?').get(companyId) as any;
    if (!company) {
      return res.status(404).json({ error: 'Corporate client organization not found.' });
    }

    // Direct linking by existing vendor ID
    if (req.body.vendorId) {
      try {
        const existingVendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.body.vendorId) as any;
        if (!existingVendor) {
          return res.status(404).json({ error: 'Vendor not found.' });
        }

        const result = db.transaction(() =>
          upsertAndLinkVendor(db, {
            vendorId: existingVendor.id,
            companyId,
            email: existingVendor.email,
            company_name: existingVendor.company_name,
          })
        )();

        if (result.pendingInvite) {
          await dispatchVendorOnboardingEmails([result.pendingInvite]);
        }

        return res.json({
          success: true,
          vendorId: result.vendor.id,
          status: result.vendor.status,
          inviteDispatched: Boolean(result.pendingInvite),
        });
      } catch (err: any) {
        return res.status(400).json({ error: err.message });
      }
    }

    const { company_name, contact_person, email, phone, gstin, pan, address } = req.body;

    if (!email || !company_name) {
      return res.status(400).json({ error: 'Company name and email are required.' });
    }

    try {
      const result = db.transaction(() =>
        upsertAndLinkVendor(db, {
          companyId,
          company_name,
          contact_person,
          email,
          phone,
          gstin,
          pan,
          address,
        })
      )();

      if (result.pendingInvite) {
        await dispatchVendorOnboardingEmails([result.pendingInvite]);
      }

      res.json({
        success: true,
        vendorId: result.vendor.id,
        status: result.vendor.status,
        onboardingType: result.pendingInvite?.onboardingType,
        inviteDispatched: Boolean(result.pendingInvite),
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Remove vendor from a company's vendor pool
  router.delete('/companies/:companyId/vendors/:vendorId', (req, res) => {
    try {
      db.prepare(`
        DELETE FROM company_vendors 
        WHERE company_id = ? AND vendor_id = ?
      `).run(req.params.companyId, req.params.vendorId);
      res.json({ success: true });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  return router;
}
