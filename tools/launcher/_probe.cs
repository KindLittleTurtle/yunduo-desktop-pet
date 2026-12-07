using System;using System.IO;
class P{static void Main(){
 Console.WriteLine("user="+Environment.UserName+" TEMP="+Path.GetTempPath()+" LOCAL="+Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
 foreach(var p in new[]{Path.Combine(Path.GetTempPath(),"probe_a.txt"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"YunduoPet","probe_b.txt")}){
   try{ Directory.CreateDirectory(Path.GetDirectoryName(p)); File.WriteAllText(p,"x"); Console.WriteLine("OK  "+p);}catch(Exception e){Console.WriteLine("FAIL "+p+" -> "+e.GetType().Name+": "+e.Message);}
 }}}
