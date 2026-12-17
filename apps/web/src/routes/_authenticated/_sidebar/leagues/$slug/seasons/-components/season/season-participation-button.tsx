import { Logout03Icon, UserAdd01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useTRPC } from "@/lib/trpc";

export function SeasonParticipationButton({
	seasonSlug,
	seasonName,
	isSeasonLocked,
}: {
	seasonSlug: string;
	seasonName: string;
	isSeasonLocked: boolean;
}) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [isOpen, setIsOpen] = useState(false);

	const { data: myPlayer } = useQuery(trpc.player.getMyPlayer.queryOptions());
	const { data: isInSeason } = useQuery(trpc.seasonPlayer.isInSeason.queryOptions({ seasonSlug }));

	const onSuccess = () => {
		setIsOpen(false);
		void queryClient.invalidateQueries({ queryKey: trpc.player.getMyPlayer.queryKey() });
		void queryClient.invalidateQueries({ queryKey: trpc.seasonPlayer.pathKey() });
		void queryClient.invalidateQueries({ queryKey: trpc.season.getFixtures.queryKey() });
	};
	const leaveMutation = useMutation(
		trpc.player.leaveNextSeasons.mutationOptions({
			onSuccess: () => {
				onSuccess();
				toast.success("You won't be added to new seasons");
			},
			onError: (err) => toast.error(err.message),
		})
	);
	const rejoinMutation = useMutation(
		trpc.player.rejoinSeasons.mutationOptions({
			onSuccess: () => {
				onSuccess();
				toast.success("You'll be added to new seasons");
			},
			onError: (err) => toast.error(err.message),
		})
	);

	if (isSeasonLocked || !myPlayer) return null;

	const hasLeft = myPlayer.disabled;
	const isPending = leaveMutation.isPending || rejoinMutation.isPending;

	return (
		<>
			<Button
				size="sm"
				variant="ghost"
				className="gap-1.5"
				onClick={() => setIsOpen(true)}
				data-testid="season-participation-button"
			>
				<HugeiconsIcon icon={hasLeft ? UserAdd01Icon : Logout03Icon} className="size-3.5" />
				{hasLeft ? "Rejoin" : "Leave"}
			</Button>
			<AlertDialog open={isOpen} onOpenChange={setIsOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{hasLeft ? "Rejoin seasons?" : "Leave after this season?"}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{hasLeft
								? `You'll be added to new seasons again.${isInSeason ? "" : ` You'll also join ${seasonName} now.`}`
								: `You'll stay in ${seasonName} and can keep playing until it ends. You won't be added to new seasons. You can rejoin anytime.`}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							variant={hasLeft ? "default" : "destructive"}
							disabled={isPending}
							onClick={() => (hasLeft ? rejoinMutation.mutate() : leaveMutation.mutate())}
							data-testid="season-participation-confirm"
						>
							{hasLeft ? "Rejoin" : "Leave"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
