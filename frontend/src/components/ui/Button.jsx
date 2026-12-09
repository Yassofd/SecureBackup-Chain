import { forwardRef } from 'react';
import { Button as HeroButton } from '@heroui/react';

// Le plugin Tailwind de HeroUI n'est pas activé (le thème de l'app est défini
// dans index.css) : les variantes HeroUI ne produisent donc aucun style.
// On applique les classes maison .btn-* correspondant à chaque variante.
const VARIANT_CLASS = {
  primary:   'btn-primary',
  solid:     'btn-primary',
  ghost:     'btn-ghost',
  outline:   'btn-outline',
  secondary: 'btn-outline',
  danger:    'btn-danger',
  success:   'btn-success',
  unstyled:  '',            // le bouton définit tout son style via className
};

const SIZE_CLASS = {
  sm: '!px-2.5 !py-1.5 !text-xs',
  md: '',
  lg: '!px-5 !py-2.5',
};

const Button = forwardRef(({ onClick, disabled, variant = 'primary', radius = 'md', size = 'md', className = '', ...props }, ref) => (
  <HeroButton
    ref={ref}
    onPress={onClick}
    isDisabled={disabled}
    radius={radius}
    size={size}
    className={[VARIANT_CLASS[variant] ?? 'btn-primary', variant === 'unstyled' ? '' : SIZE_CLASS[size] || '', className].filter(Boolean).join(' ')}
    {...props}
  />
));

Button.displayName = 'Button';

export default Button;
