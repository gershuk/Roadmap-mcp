import React from 'react';

interface ColorPickerProps {
  selectedColor: string;
  onChange: (color: string) => void;
  className?: string;
}

const PRESET_COLORS = [
  '#FF6B6B', // red
  '#FF9F43', // orange
  '#FDCB6E', // yellow
  '#6C5CE7', // purple
  '#74B9FF', // blue
  '#00B894', // green
  '#00CEC9', // teal
  '#E17055', // coral
  '#FAB1A0', // pink
  '#55A3FF', // sky blue
  '#A29BFE', // lavender
  '#FD79A8', // rose
];

/**
 * ColorPicker component for selecting from a set of preset colors
 */
const ColorPicker: React.FC<ColorPickerProps> = ({
  selectedColor,
  onChange,
  className = '',
}) => {
  return (
    <div className={`flex flex-wrap gap-2.5 ${className}`}>
      {PRESET_COLORS.map((color) => {
        const isSelected = selectedColor.toLowerCase() === color.toLowerCase();
        
        return (
          <button
            key={color}
            type="button"
            onClick={() => onChange(color)}
            className={`w-8 h-8 rounded-full transition-all duration-300 hover:scale-110 active:scale-90 ${
              isSelected 
                ? 'border-2 border-white shadow-[0_0_0_2px_rgba(0,0,0,0.1),0_8_16px_-4px_rgba(0,0,0,0.2)] scale-115 z-10' 
                : 'hover:shadow-md'
            }`}
            style={{ backgroundColor: color }}
            title={color}
            aria-label={`Select color ${color}`}
          />
        );
      })}
    </div>
  );
};

export default ColorPicker;
