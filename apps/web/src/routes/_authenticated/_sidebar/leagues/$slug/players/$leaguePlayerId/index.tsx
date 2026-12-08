import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PlayerProfile } from "@/components/player-profile/player-profile";
import { trpcClient } from "@/lib/trpc";

export const Route = createFileRoute(
	"/_authenticated/_sidebar/leagues/$slug/players/$leaguePlayerId/"
)({
	component: LeaguePlayerProfilePage,
});

function LeaguePlayerProfilePage() {
	const { slug, leaguePlayerId } = Route.useParams();
	const { data: activeSeason, isLoading } = useQuery({
		queryKey: ["activeSeason", slug],
		queryFn: () => trpcClient.season.findActive.query(),
	});

	return (
		<PlayerProfile
			leagueSlug={slug}
			playerId={leaguePlayerId}
			season={activeSeason ?? null}
			isSeasonLoading={isLoading}
		/>
	);
}
