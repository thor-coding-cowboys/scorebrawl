import { Header } from "@/components/layout/header";
import { Skeleton } from "@/components/ui/skeleton";
import { truncateSlug } from "@coding-cowboys/scorebrawl-core/presentation";
import { EloPlayerProfile } from "./elo-player-profile";
import { PointsPlayerProfile } from "./points-player-profile";
import type { ProfileSeason } from "./profile-season";

export function PlayerProfile({
	leagueSlug,
	playerId,
	season,
	isSeasonLoading,
}: {
	leagueSlug: string;
	playerId: string;
	season: ProfileSeason | null;
	isSeasonLoading: boolean;
}) {
	if (isSeasonLoading) {
		return (
			<>
				<Header
					breadcrumbs={[
						{ name: "Leagues", href: "/leagues" },
						{ name: truncateSlug(leagueSlug), href: `/leagues/${leagueSlug}` },
						{ name: "Player" },
					]}
				/>
				<div className="flex flex-1 flex-col gap-4 p-4 pt-0">
					<Skeleton className="h-32 w-full" />
					<div className="grid grid-cols-2 md:grid-cols-4 gap-4">
						{Array.from({ length: 4 }).map((_, i) => (
							<Skeleton key={`stat-skeleton-${String(i)}`} className="h-28 w-full" />
						))}
					</div>
				</div>
			</>
		);
	}

	if (season?.scoreType === "3-1-0") {
		return <PointsPlayerProfile leagueSlug={leagueSlug} playerId={playerId} season={season} />;
	}

	return <EloPlayerProfile leagueSlug={leagueSlug} playerId={playerId} season={season} />;
}
