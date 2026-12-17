import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import { HeaderIconButton } from "@/components/nav/header-buttons";
import { useTRPC } from "@/lib/trpc";

export function useSeasonParticipation({ isLocked }: { isLocked: boolean }) {
	const trpc = useTRPC();
	const { data: myPlayer } = useQuery(trpc.player.getMyPlayer.queryOptions());
	return { canToggle: !isLocked && Boolean(myPlayer), hasLeft: Boolean(myPlayer?.disabled) };
}

export function SeasonParticipationButton({
	seasonSlug,
	seasonName,
	isLocked,
}: {
	seasonSlug: string;
	seasonName: string;
	isLocked: boolean;
}) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const { canToggle, hasLeft } = useSeasonParticipation({ isLocked });
	const { data: isInSeason } = useQuery(trpc.seasonPlayer.isInSeason.queryOptions({ seasonSlug }));

	const onSuccess = () => {
		void queryClient.invalidateQueries({ queryKey: trpc.player.getMyPlayer.queryKey() });
		void queryClient.invalidateQueries({ queryKey: trpc.seasonPlayer.pathKey() });
		void queryClient.invalidateQueries({ queryKey: trpc.season.getFixtures.queryKey() });
	};
	const onError = (err: { message: string }) => Alert.alert("Error", err.message);

	const leaveMutation = useMutation(
		trpc.player.leaveNextSeasons.mutationOptions({ onSuccess, onError })
	);
	const rejoinMutation = useMutation(
		trpc.player.rejoinSeasons.mutationOptions({ onSuccess, onError })
	);

	if (!canToggle) return null;

	const confirm = () => {
		if (leaveMutation.isPending || rejoinMutation.isPending) return;
		if (hasLeft) {
			Alert.alert(
				"Rejoin seasons?",
				`You'll be added to new seasons again.${isInSeason ? "" : ` You'll also join ${seasonName} now.`}`,
				[
					{ text: "Cancel", style: "cancel" },
					{ text: "Rejoin", onPress: () => rejoinMutation.mutate() },
				]
			);
			return;
		}
		Alert.alert(
			"Leave after this season?",
			`You'll stay in ${seasonName} and can keep playing until it ends. You won't be added to new seasons. You can rejoin anytime.`,
			[
				{ text: "Cancel", style: "cancel" },
				{ text: "Leave", style: "destructive", onPress: () => leaveMutation.mutate() },
			]
		);
	};

	return (
		<HeaderIconButton
			icon={
				hasLeft
					? { ios: "person.badge.plus", android: "person_add", web: "person_add" }
					: { ios: "rectangle.portrait.and.arrow.right", android: "logout", web: "logout" }
			}
			label={hasLeft ? "Rejoin seasons" : "Leave after this season"}
			onPress={confirm}
		/>
	);
}
