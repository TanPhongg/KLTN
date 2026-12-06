import { getViewerContext } from "../viewer-context";
import { Brand } from "./Brand";
import { HeaderSearch } from "./HeaderSearch";
import { HeaderExperience } from "./HeaderExperience";
import { HeaderNav } from "./HeaderNav";
import { getSubscription } from "@/db/runtime";
import { getLatestPaidPlanForUser } from "@/lib/membership";

export async function SiteHeader({ initialSearchQuery = "" }: { initialSearchQuery?: string } = {}) {
  const context = await getViewerContext();
  const [subscription, paidPlan] = context
    ? await Promise.all([
        getSubscription(context.viewer.id),
        getLatestPaidPlanForUser(context.viewer.id, context.user.email),
      ])
    : [null, null];

  const resolvedPlan =
    paidPlan?.planCode ??
    (subscription?.status === "active" ? subscription.planCode : null);

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <HeaderNav />
        <div className="header-actions">
          <HeaderSearch initialQuery={initialSearchQuery} />
          <HeaderExperience viewer={context ? {
            displayName: context.user.displayName,
            profileName: context.profile.name,
            avatarColor: context.profile.avatarColor,
            avatarUrl: context.profile.avatarUrl,
            currentPlan: resolvedPlan,
          } : null} />
        </div>
      </div>
    </header>
  );
}