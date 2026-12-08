import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { achievementCatalog } from "@coding-cowboys/scorebrawl-core/achievements";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { achievementIcons } from "@/lib/achievements";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

export function AchievementsCard({ playerId }: { playerId: string }) {
	const trpc = useTRPC();
	const { data: achievements, isLoading: achievementsLoading } = useQuery(
		trpc.achievement.getByPlayerId.queryOptions({ playerId })
	);
	const earnedAtMap = new Map<string, Date>((achievements ?? []).map((a) => [a.type, a.createdAt]));

	return (
		<Card>
			<CardHeader>
				<CardTitle>Achievements</CardTitle>
				<CardDescription>Unlocked gaming milestones and accomplishments</CardDescription>
			</CardHeader>
			<CardContent>
				{achievementsLoading ? (
					<div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
						{Array.from({ length: 6 }).map((_, i) => (
							<div
								key={`achievement-skeleton-${String(i)}`}
								className="flex flex-col items-center space-y-2"
							>
								<Skeleton className="w-16 h-16 rounded-full" />
								<Skeleton className="h-4 w-20" />
							</div>
						))}
					</div>
				) : (
					<div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
						{Object.entries(achievementCatalog).map(([type, meta]) => {
							const earned = earnedAtMap.has(type);
							return (
								<div key={type} className="flex flex-col items-center space-y-2 text-center">
									<div
										className={cn(
											"w-16 h-16 rounded-full flex items-center justify-center border-2 transition-colors",
											earned
												? "bg-primary/10 border-primary/30 text-primary"
												: "bg-muted/30 border-border/50 text-muted-foreground/40 grayscale"
										)}
									>
										<HugeiconsIcon icon={achievementIcons[meta.iconKey]} className="size-8" />
									</div>
									<div className="space-y-0.5">
										<p className={cn("text-sm font-medium", !earned && "text-muted-foreground")}>
											{meta.name}
										</p>
										<p className="text-[11px] text-muted-foreground/70">
											{earned ? earnedAtMap.get(type)!.toLocaleDateString() : meta.requirement}
										</p>
									</div>
								</div>
							);
						})}
					</div>
				)}
			</CardContent>
		</Card>
	);
}
