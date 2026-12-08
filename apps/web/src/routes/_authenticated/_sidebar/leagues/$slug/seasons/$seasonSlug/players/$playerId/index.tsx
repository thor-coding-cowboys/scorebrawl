import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PlayerProfile } from "@/components/player-profile/player-profile";
import { useTRPC } from "@/lib/trpc";

export const Route = createFileRoute(
	"/_authenticated/_sidebar/leagues/$slug/seasons/$seasonSlug/players/$playerId/"
)({
	component: SeasonPlayerProfilePage,
});

function SeasonPlayerProfilePage() {
	const { slug, seasonSlug, playerId } = Route.useParams();
	const trpc = useTRPC();
	const { data: season, isLoading } = useQuery(trpc.season.getBySlug.queryOptions({ seasonSlug }));

	return (
		<PlayerProfile
			leagueSlug={slug}
			playerId={playerId}
			season={season ?? null}
			isSeasonLoading={isLoading}
		/>
	);
}
