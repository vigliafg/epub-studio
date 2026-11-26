import { useStore } from '../state/store';
import { AllToolsHub } from '../ui/AllTools';
import { SlimmerTool } from './SlimmerTool';
import { SplitterTool } from './SplitterTool';
import { CheckTool } from './CheckTool';
import { MetadataTool } from './MetadataTool';
import { SiteTool } from './SiteTool';
import {
  AboutTool,
  AddFileTool,
  AnnotationsTool,
  CalibreTool,
  ExportTool,
  PolishTool,
  RemoveFileTool,
  RenameTool,
  ReplaceTool,
  ShortcutsTool,
  UpgradeTool,
} from './FileTools';
import { closeTool } from '../actions';

export function ToolHost() {
  const toolId = useStore((s) => s.toolId);
  if (!toolId) return null;

  switch (toolId) {
    case 'hub':
      return <AllToolsHub onClose={closeTool} />;
    case 'slimmer':
      return <SlimmerTool />;
    case 'splitter':
      return <SplitterTool />;
    case 'check':
      return <CheckTool />;
    case 'metadata':
      return <MetadataTool />;
    case 'site':
      return <SiteTool />;
    case 'replace':
      return <ReplaceTool />;
    case 'rename':
      return <RenameTool />;
    case 'addfile':
      return <AddFileTool />;
    case 'removefile':
      return <RemoveFileTool />;
    case 'export':
      return <ExportTool />;
    case 'annotations':
      return <AnnotationsTool />;
    case 'upgrade':
      return <UpgradeTool />;
    case 'polish':
      return <PolishTool />;
    case 'calibre':
      return <CalibreTool />;
    case 'about':
      return <AboutTool />;
    case 'shortcuts':
      return <ShortcutsTool />;
    default:
      return <AllToolsHub onClose={closeTool} />;
  }
}
