import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
	Activity01Icon,
	Calendar01Icon,
	FootballIcon,
	GitCompareIcon,
	RankingIcon,
	StarIcon,
	Target01Icon,
	UserMultiple02Icon,
} from "@hugeicons/core-free-icons";
import { sortStandings, truncateSlug } from "@coding-cowboys/scorebrawl-core/presentation";
import { Header } from "@/components/layout/header";
import { AvatarWithFallback } from "@/components/ui/avatar-with-fallback";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useStandings } from "@/lib/collections";
import { formColors, type FormResult } from "@/lib/theme-tokens";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { AchievementsCard } from "./achievements-card";
import type { ProfileSeason } from "./profile-season";

const resultLabel: Record<FormResult, string> = { W: "Win", D: "Draw", L: "Loss" };

const ordinal = (n: number) => {
	const suffixes = ["th", "st", "nd", "rd"];
	const v = n % 100;
	return `${n}${suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0]}`;
};

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function StatCard({
	title,
	icon,
	glow,
	iconColor,
	isLoading,
	value,
	detail,
}: {
	title: string;
	icon: IconSvgElement;
	glow: string;
	iconColor: string;
	isLoading: boolean;
	value: ReactNode;
	detail: ReactNode;
}) {
	return (
		<Card className="relative overflow-hidden">
			<div className={cn("absolute inset-0", glow)} />
			<CardHeader className="relative flex flex-row items-center justify-between space-y-0 pb-2">
				<CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
				<HugeiconsIcon icon={icon} className={cn("size-4", iconColor)} />
			</CardHeader>
			<CardContent className="relative">
				{isLoading ? (
					<>
						<Skeleton className="h-8 w-16 mb-2" />
						<Skeleton className="h-4 w-24" />
					</>
				) : (
					<>
						<div className="text-2xl font-bold">{value}</div>
						<p className="text-xs text-muted-foreground">{detail}</p>
					</>
				)}
			</CardContent>
		</Card>
	);
}

function ResultTile({ result, className }: { result: FormResult; className?: string }) {
	return (
		<div
			className={cn("flex items-center justify-center text-sm font-bold", className)}
			style={{
				color: formColors[result],
				backgroundColor: `color-mix(in oklab, ${formColors[result]} 18%, transparent)`,
			}}
		>
			{result}
		</div>
	);
}

function ListSkeleton({ rows }: { rows: number }) {
	return (
		<div className="space-y-3">
			{Array.from({ length: rows }).map((_, i) => (
				<Skeleton key={`row-skeleton-${String(i)}`} className="h-12 w-full" />
			))}
		</div>
	);
}

function EmptyText({ children }: { children: ReactNode }) {
	return <div className="text-center text-sm text-muted-foreground py-8">{children}</div>;
}

export function PointsPlayerProfile({
	leagueSlug,
	playerId,
	season,
}: {
	leagueSlug: string;
	playerId: string;
	season: ProfileSeason;
}) {
	const trpc = useTRPC();
	const { standings, isLoading: standingsLoading } = useStandings(season.slug);
	const {
		data: profile,
		isLoading: profileLoading,
		error: profileError,
	} = useQuery(trpc.player.getSeasonProfile.queryOptions({ seasonSlug: season.slug, playerId }));

	const table = sortStandings(standings);
	const position = table.findIndex((row) => row.playerId === playerId) + 1;
	const standing = position > 0 ? table[position - 1] : undefined;

	const breadcrumbs = [
		{ name: "Leagues", href: "/leagues" },
		{ name: truncateSlug(leagueSlug), href: `/leagues/${leagueSlug}` },
		{ name: "Seasons", href: `/leagues/${leagueSlug}/seasons` },
		{ name: season.name, href: `/leagues/${leagueSlug}/seasons/${season.slug}` },
		{ name: standing?.name ?? "Player" },
	];

	if (profileError || (!standingsLoading && !standing)) {
		return (
			<>
				<Header breadcrumbs={breadcrumbs} />
				<div className="flex flex-1 flex-col gap-4 p-4 pt-0">
					<Card>
						<CardContent className="p-6">
							<h2 className="text-xl font-bold mb-2">Player Not In Season</h2>
							<p className="text-muted-foreground">
								This player does not take part in {season.name}.
							</p>
						</CardContent>
					</Card>
				</div>
			</>
		);
	}

	const played = standing?.matchCount ?? 0;
	const wins = standing?.winCount ?? 0;
	const draws = standing?.drawCount ?? 0;
	const losses = standing?.lossCount ?? 0;
	const points = standing?.score ?? 0;
	const pointsPerGame = played > 0 ? (points / played).toFixed(2) : "0.00";
	const winRate = played > 0 ? Math.round((wins / played) * 100) : 0;
	const goalsFor = profile?.goalsFor ?? 0;
	const goalsAgainst = profile?.goalsAgainst ?? 0;
	const form = (profile?.recentResults ?? []).slice(0, 5).map((match) => match.result);
	const formPoints = form.reduce((sum, r) => sum + (r === "W" ? 3 : r === "D" ? 1 : 0), 0);

	return (
		<>
			<Header breadcrumbs={breadcrumbs} />
			<div className="flex flex-1 flex-col gap-4 p-4 pt-0" data-testid="points-player-profile">
				<Card>
					<CardContent className="p-6">
						<div className="flex items-center gap-4">
							{standingsLoading || !standing ? (
								<>
									<Skeleton className="h-16 w-16 rounded-lg" />
									<div className="space-y-2">
										<Skeleton className="h-8 w-64" />
										<Skeleton className="h-6 w-40" />
									</div>
								</>
							) : (
								<>
									<AvatarWithFallback
										src={standing.image}
										name={standing.name}
										alt={standing.name}
										size="xl"
									/>
									<div className="min-w-0">
										<h1 className="text-3xl font-bold truncate">{standing.name}</h1>
										<div className="flex flex-wrap items-center gap-2 mt-1">
											<Badge variant="secondary">
												{played > 0 ? `${ordinal(position)} of ${table.length}` : "Not ranked yet"}
											</Badge>
											<Badge variant="secondary">{points} pts</Badge>
											<Link
												to="/leagues/$slug/players/compare"
												params={{ slug: leagueSlug }}
												search={{ p1: playerId }}
												className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-none border border-border bg-background hover:bg-muted transition-colors"
											>
												<HugeiconsIcon icon={GitCompareIcon} className="size-3.5" />
												Compare
											</Link>
										</div>
									</div>
								</>
							)}
						</div>
					</CardContent>
				</Card>

				<div className="grid grid-cols-2 md:grid-cols-4 gap-4">
					<StatCard
						title="Points"
						icon={StarIcon}
						glow="card-glow-blue"
						iconColor="text-blue-600"
						isLoading={standingsLoading}
						value={points}
						detail={`${pointsPerGame} per game`}
					/>
					<StatCard
						title="Record"
						icon={Target01Icon}
						glow="card-glow-emerald"
						iconColor="text-emerald-600"
						isLoading={standingsLoading}
						value={`${wins}-${draws}-${losses}`}
						detail={`${played} played · ${winRate}% wins`}
					/>
					<StatCard
						title="Goal Difference"
						icon={FootballIcon}
						glow="card-glow-amber"
						iconColor="text-amber-600"
						isLoading={profileLoading}
						value={signed(goalsFor - goalsAgainst)}
						detail={`${goalsFor} scored · ${goalsAgainst} conceded`}
					/>
					<StatCard
						title="Position"
						icon={RankingIcon}
						glow="card-glow-purple"
						iconColor="text-purple-600"
						isLoading={standingsLoading}
						value={played > 0 ? ordinal(position) : "-"}
						detail={`of ${table.length} players`}
					/>
				</div>

				<div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<HugeiconsIcon icon={Activity01Icon} className="size-5 text-emerald-500" />
								Form
							</CardTitle>
							<CardDescription>Last {form.length || 5} matches, newest first</CardDescription>
						</CardHeader>
						<CardContent>
							{profileLoading ? (
								<Skeleton className="h-12 w-64" />
							) : form.length === 0 ? (
								<EmptyText>No matches played yet</EmptyText>
							) : (
								<div className="space-y-3">
									<div className="flex gap-2">
										{form.map((result, index) => (
											<ResultTile
												key={`form-${String(index)}-${result}`}
												result={result}
												className="size-10"
											/>
										))}
									</div>
									<p className="text-sm text-muted-foreground">
										{formPoints} of {form.length * 3} possible points
									</p>
								</div>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<HugeiconsIcon icon={Calendar01Icon} className="size-5 text-blue-500" />
								Next Fixtures
							</CardTitle>
							<CardDescription>
								{profile
									? `${profile.upcomingFixtures.length} fixture${profile.upcomingFixtures.length === 1 ? "" : "s"} left`
									: "Unplayed fixtures"}
							</CardDescription>
						</CardHeader>
						<CardContent>
							{profileLoading ? (
								<ListSkeleton rows={2} />
							) : !profile || profile.upcomingFixtures.length === 0 ? (
								<EmptyText>No fixtures left</EmptyText>
							) : (
								<div className="divide-y divide-border border">
									{profile.upcomingFixtures.slice(0, 5).map((fixture) => (
										<div key={fixture.fixtureId} className="flex items-center gap-3 p-3">
											<AvatarWithFallback
												src={fixture.opponent.image}
												name={fixture.opponent.name}
												size="md"
											/>
											<div className="min-w-0 flex-1">
												<p className="font-medium truncate">vs {fixture.opponent.name}</p>
												<p className="text-xs text-muted-foreground">
													Matchday {fixture.round} · {fixture.isHome ? "Home" : "Away"}
												</p>
											</div>
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</div>

				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<HugeiconsIcon icon={UserMultiple02Icon} className="size-5 text-purple-500" />
							Head-to-Head
						</CardTitle>
						<CardDescription>Record against each opponent this season</CardDescription>
					</CardHeader>
					<CardContent>
						{profileLoading ? (
							<ListSkeleton rows={3} />
						) : !profile || profile.headToHead.length === 0 ? (
							<EmptyText>No opponents faced yet</EmptyText>
						) : (
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Opponent</TableHead>
										<TableHead className="text-center">P</TableHead>
										<TableHead className="text-center">W</TableHead>
										<TableHead className="text-center">D</TableHead>
										<TableHead className="text-center">L</TableHead>
										<TableHead className="text-center">Goals</TableHead>
										<TableHead className="text-center">Pts</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{profile.headToHead.map((record) => (
										<TableRow key={record.playerId}>
											<TableCell>
												<div className="flex items-center gap-2">
													<AvatarWithFallback src={record.image} name={record.name} size="sm" />
													<span className="font-medium">{record.name}</span>
												</div>
											</TableCell>
											<TableCell className="text-center">{record.played}</TableCell>
											<TableCell className="text-center">{record.wins}</TableCell>
											<TableCell className="text-center">{record.draws}</TableCell>
											<TableCell className="text-center">{record.losses}</TableCell>
											<TableCell className="text-center">
												{record.goalsFor}:{record.goalsAgainst}
											</TableCell>
											<TableCell className="text-center font-bold">
												{record.wins * 3 + record.draws}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>Recent Results</CardTitle>
						<CardDescription>Latest matches and points earned</CardDescription>
					</CardHeader>
					<CardContent>
						{profileLoading ? (
							<ListSkeleton rows={3} />
						) : !profile || profile.recentResults.length === 0 ? (
							<EmptyText>No matches played yet</EmptyText>
						) : (
							<div className="divide-y divide-border border">
								{profile.recentResults.map((match) => (
									<div key={match.matchId} className="flex items-center justify-between gap-3 p-3">
										<div className="flex items-center gap-3 min-w-0">
											<ResultTile result={match.result} className="size-10 shrink-0" />
											<div className="min-w-0">
												<p className="font-medium truncate">
													vs {match.opponents.map((o) => o.name).join(" & ")}
												</p>
												<p className="text-sm text-muted-foreground">
													{match.goalsFor} - {match.goalsAgainst} ·{" "}
													{new Date(match.createdAt).toLocaleDateString()}
												</p>
											</div>
										</div>
										<div className="text-right shrink-0">
											<p className="font-medium">{resultLabel[match.result]}</p>
											<p className="text-sm text-muted-foreground">
												{signed(match.pointsGained)} pts
											</p>
										</div>
									</div>
								))}
							</div>
						)}
					</CardContent>
				</Card>

				<AchievementsCard playerId={playerId} />
			</div>
		</>
	);
}
