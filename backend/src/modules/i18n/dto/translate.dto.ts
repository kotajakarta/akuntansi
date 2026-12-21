import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class TranslateTextsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(1000, { each: true })
  texts: string[];

  @IsIn(['id', 'en'])
  targetLang: 'id' | 'en';

  @IsOptional()
  @IsIn(['id', 'en', 'auto'])
  sourceLang?: 'id' | 'en' | 'auto';
}
