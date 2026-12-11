import {
	WidgetPresentation,
	type WidgetPresentationController
} from '$lib/controllers/widgets/presentation';
import { WidgetEvaluationService } from '$lib/services/widgets/edits';
import { WidgetPatchService } from '$lib/services/widgets/patches';
import { WidgetActionService } from '$lib/services/widgets/actions';
import { WidgetInspectionService } from '$lib/services/widgets/inspection';
import { WidgetDescriptionService } from '$lib/services/widgets/descriptions';

export const createWidgetPresentationController = (): WidgetPresentationController =>
	new WidgetPresentation(
		new WidgetEvaluationService(),
		new WidgetPatchService(),
		new WidgetActionService(),
		new WidgetInspectionService(),
		new WidgetDescriptionService()
	);
