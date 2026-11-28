import React from 'react';
import { KhungGioModal } from './KhungGioModal';

export const PeriodConfigModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (message: string) => void;
}> = (props) => {
  return <KhungGioModal {...props} />;
};

export default PeriodConfigModal;
