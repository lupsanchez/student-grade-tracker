import "server-only";
import { createClient } from "@supabase/supabase-js";

export type AuthUserResult =
  | { success: true; action: "invited" | "linked" | "skipped"; userId: string }
  | { success: false; reason: string };

/**
 * Creates or links a Supabase Auth user for staff import.
 * Uses the service role key (admin API) to invite users or link existing auth accounts.
 * 
 * @param email - Staff member's email
 * @param fullName - Staff member's full name
 * @param profileId - The profile ID to link (should match the auth user ID if exists)
 * @returns Result indicating what action was taken or why it failed, with userId on success
 */
export async function ensureAuthUser(
  email: string,
  fullName: string,
  profileId?: string,
): Promise<AuthUserResult> {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (!serviceRoleKey) {
    return { success: false, reason: "SUPABASE_SERVICE_ROLE_KEY not configured" };
  }

  if (!supabaseUrl) {
    return { success: false, reason: "NEXT_PUBLIC_SUPABASE_URL not configured" };
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    return { success: false, reason: "Invalid email address" };
  }

  try {
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    let existingUser = null;
    let page = 1;
    const perPage = 1000;
    
    while (true) {
      const { data: listResult, error: listError } = await adminClient.auth.admin.listUsers({
        page,
        perPage,
      });

      if (listError) {
        return { success: false, reason: listError.message };
      }

      const found = listResult.users.find(u => u.email?.toLowerCase() === normalizedEmail);
      if (found) {
        existingUser = found;
        break;
      }
      
      if (listResult.users.length < perPage) break;
      page++;
    }

    if (existingUser) {
      if (profileId && existingUser.id !== profileId) {
        return {
          success: false,
          reason: `Auth user exists with different ID (${existingUser.id} vs ${profileId})`,
        };
      }
      return { success: true, action: "linked", userId: existingUser.id };
    }

    const { data: inviteData, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(normalizedEmail, {
      data: {
        full_name: fullName,
      },
    });

    if (inviteError) {
      if (inviteError.message.toLowerCase().includes("already exists") || 
          inviteError.message.toLowerCase().includes("already registered")) {
        let retryUser = null;
        let retryPage = 1;
        
        while (true) {
          const { data: retryListResult, error: retryListError } = await adminClient.auth.admin.listUsers({
            page: retryPage,
            perPage,
          });

          if (retryListError) {
            return { success: false, reason: "User exists but could not retrieve ID" };
          }

          const found = retryListResult.users.find(u => u.email?.toLowerCase() === normalizedEmail);
          if (found) {
            retryUser = found;
            break;
          }
          
          if (retryListResult.users.length < perPage) break;
          retryPage++;
        }
        
        if (retryUser) {
          return { success: true, action: "linked", userId: retryUser.id };
        }
        return { success: false, reason: "User exists but could not retrieve ID" };
      }
      return { success: false, reason: inviteError.message };
    }

    if (!inviteData.user) {
      return { success: false, reason: "Invite succeeded but no user returned" };
    }

    return { success: true, action: "invited", userId: inviteData.user.id };
  } catch (error) {
    return {
      success: false,
      reason: error instanceof Error ? error.message : "Unknown error creating auth user",
    };
  }
}

function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}
